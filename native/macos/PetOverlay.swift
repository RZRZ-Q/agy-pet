import AppKit
import CoreGraphics
import Foundation
import WebKit

// ---------------------------------------------------------------------------
// Persisted Overlay Preferences
// ---------------------------------------------------------------------------
struct OverlayPrefs: Codable {
    var prefsVersion: Int? = 2
    var attachMode: String = "desktop" // "desktop" (all Spaces) | "antigravity" (follow window)
    var size: String = "medium"        // "small" | "medium" | "large"
    var offsetFromRight: Double = 36
    var offsetFromBottom: Double = 14
    var desktopX: Double? = nil
    var desktopY: Double? = nil
}

struct PetMenuItemInfo {
    let id: String
    let name: String
    let source: String
}

// ---------------------------------------------------------------------------
// Frameless Transparent Floating Panel (supports key focus for Chinese IME!)
// ---------------------------------------------------------------------------
final class FloatingPetPanel: NSPanel {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }
}

// ---------------------------------------------------------------------------
// Transparent WKWebView (passes all DOM clicks/inputs natively; right-click menu)
// ---------------------------------------------------------------------------
protocol PetWebViewMenuDelegate: AnyObject {
    func petWebViewRequestContextMenu(with event: NSEvent)
}

final class TransparentPetWebView: WKWebView {
    weak var menuDelegate: PetWebViewMenuDelegate?

    override var isOpaque: Bool { false }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override func rightMouseDown(with event: NSEvent) {
        menuDelegate?.petWebViewRequestContextMenu(with: event)
    }

    override func willOpenMenu(_ menu: NSMenu, with event: NSEvent) {
        menu.removeAllItems()
    }
}

// ---------------------------------------------------------------------------
// Main Overlay Application Delegate
// ---------------------------------------------------------------------------
final class PetOverlayApp: NSObject, NSApplicationDelegate, WKScriptMessageHandler, PetWebViewMenuDelegate {
    private let baseUrl: String
    private let dataDir: String
    private let parentPid: Int32
    private let isChinese: Bool

    private var prefs = OverlayPrefs()
    private var panel: FloatingPetPanel!
    private var webView: TransparentPetWebView!

    private var pets: [PetMenuItemInfo] = []
    private var activePetId: String = ""
    private var showSubagents: Bool = true
    private var hasCompanions: Bool = false
    private var expanded: Bool = false
    private var inputFocused: Bool = false
    private var interactiveRects: [CGRect] = [CGRect(x: 35, y: 30, width: 165, height: 220)]

    // Canvas drag tracking via local event monitor (never blocks DOM buttons/inputs!)
    private var possibleDrag = false
    private var isDragging = false
    private var dragNotifiedJs = false
    private var dragStartMouse: NSPoint = .zero
    private var dragStartOrigin: NSPoint = .zero

    private var menuOpen = false
    private var lastGazeX: Int = -99999
    private var lastGazeY: Int = -99999
    private var lastAgyFrame: NSRect? = nil
    private var previousFrontApp: NSRunningApplication? = nil
    private var resizeGraceUntil: Date = .distantPast

    private var gazeTimer: Timer?
    private var windowTimer: Timer?
    private var watchdogTimer: Timer?
    private var eventMonitor: Any?
    private var globalMouseMonitor: Any?

    init(baseUrl: String, dataDir: String, parentPid: Int32, isChinese: Bool) {
        self.baseUrl = baseUrl
        self.dataDir = dataDir
        self.parentPid = parentPid
        self.isChinese = isChinese
        super.init()
        loadPrefs()
    }

    private func t(_ zh: String, _ en: String) -> String {
        isChinese ? zh : en
    }

    private var prefsFileUrl: URL {
        URL(fileURLWithPath: dataDir).appendingPathComponent("overlay_prefs.json")
    }

    private func loadPrefs() {
        guard let data = try? Data(contentsOf: prefsFileUrl),
              var decoded = try? JSONDecoder().decode(OverlayPrefs.self, from: data) else {
            return
        }
        // Migrate legacy v1 default ("antigravity") -> "desktop" so pet stays visible across Spaces
        if (decoded.prefsVersion ?? 1) < 2 {
            decoded.prefsVersion = 2
            if decoded.attachMode == "antigravity" {
                decoded.attachMode = "desktop"
            }
            prefs = decoded
            savePrefs()
            return
        }
        prefs = decoded
    }

    private func savePrefs() {
        try? FileManager.default.createDirectory(atPath: dataDir, withIntermediateDirectories: true)
        if let data = try? JSONEncoder().encode(prefs) {
            try? data.write(to: prefsFileUrl, options: .atomic)
        }
    }

    private func targetPanelSize() -> NSSize {
        if expanded {
            let h: CGFloat
            switch prefs.size {
            case "small": h = 516
            case "large": h = 586
            default:      h = 548
            }
            return NSSize(width: 348, height: h)
        }
        let baseW: CGFloat
        let baseH: CGFloat
        switch prefs.size {
        case "small":
            baseW = 286; baseH = 274
        case "large":
            baseW = 348; baseH = 346
        default:
            baseW = 316; baseH = 306
        }
        let extraW: CGFloat = (showSubagents && hasCompanions) ? 72 : 0
        return NSSize(width: baseW + extraW, height: baseH)
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)

        let initSize = targetPanelSize()
        let startOrigin = computeInitialOrigin(size: initSize)

        panel = FloatingPetPanel(
            contentRect: NSRect(origin: startOrigin, size: initSize),
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.level = .statusBar
        panel.hidesOnDeactivate = false
        panel.isMovable = false
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        panel.ignoresMouseEvents = false

        let config = WKWebViewConfiguration()
        config.userContentController.add(self, name: "petOverlay")
        config.preferences.setValue(false, forKey: "developerExtrasEnabled")

        webView = TransparentPetWebView(frame: NSRect(origin: .zero, size: initSize), configuration: config)
        webView.autoresizingMask = [.width, .height]
        webView.setValue(false, forKey: "drawsBackground")
        if #available(macOS 12.0, *) {
            webView.underPageBackgroundColor = .clear
        }
        webView.menuDelegate = self
        panel.contentView = webView

        var urlStr = baseUrl
        let sep = urlStr.contains("?") ? "&" : "?"
        urlStr += "\(sep)size=\(prefs.size)"
        if let url = URL(string: urlStr) {
            webView.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 10))
        }

        panel.orderFrontRegardless()

        // Local monitor for smooth window drag initiated only from pet canvas
        eventMonitor = NSEvent.addLocalMonitorForEvents(matching: [.leftMouseDragged, .leftMouseUp]) { [weak self] event in
            self?.handleMonitoredMouse(event)
            return event
        }

        // Global click monitor: clicking anywhere outside the expanded overlay smoothly collapses the banner stack
        globalMouseMonitor = NSEvent.addGlobalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown]) { [weak self] _ in
            guard let self = self, self.expanded, !self.menuOpen, self.panel != nil else { return }
            let pt = NSEvent.mouseLocation
            if !self.panel.frame.contains(pt) {
                self.webView.evaluateJavaScript("window.__petOverlay && window.__petOverlay.collapsePopover()", completionHandler: nil)
            }
        }

        // 25Hz global mouse gaze tracking + smart multi-rect click-through
        gazeTimer = Timer.scheduledTimer(withTimeInterval: 0.04, repeats: true) { [weak self] _ in
            self?.tickPointerAndHitTest()
        }
        if let t = gazeTimer { RunLoop.main.add(t, forMode: .common) }

        // 5Hz Antigravity window anchor & occlusion-aware visibility sync
        windowTimer = Timer.scheduledTimer(withTimeInterval: 0.20, repeats: true) { [weak self] _ in
            self?.tickWindowAnchor()
        }
        if let t = windowTimer { RunLoop.main.add(t, forMode: .common) }

        // Re-assert overlay visibility smoothly across macOS Space swipes & display changes
        NSWorkspace.shared.notificationCenter.addObserver(
            self,
            selector: #selector(handleActiveSpaceChanged),
            name: NSWorkspace.activeSpaceDidChangeNotification,
            object: nil
        )
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleScreenParametersChanged),
            name: NSApplication.didChangeScreenParametersNotification,
            object: nil
        )

        // Parent sidecar watchdog
        if parentPid > 1 {
            watchdogTimer = Timer.scheduledTimer(withTimeInterval: 2.0, repeats: true) { [weak self] _ in
                guard let self = self else { return }
                let alive = (kill(self.parentPid, 0) == 0) || (errno == EPERM)
                if !alive {
                    NSApp.terminate(nil)
                }
            }
            if let t = watchdogTimer { RunLoop.main.add(t, forMode: .common) }
        }
    }

    @objc private func handleActiveSpaceChanged() {
        let reinforce = { [weak self] in
            guard let self = self, self.panel != nil else { return }
            self.panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
            self.panel.level = .statusBar
            if self.prefs.attachMode == "desktop" {
                self.ensureOnScreen()
                self.panel.orderFrontRegardless()
            } else {
                self.tickWindowAnchor()
            }
        }
        reinforce()
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.16, execute: reinforce)
    }

    @objc private func handleScreenParametersChanged() {
        if prefs.attachMode == "desktop" {
            ensureOnScreen()
            panel.orderFrontRegardless()
        } else {
            tickWindowAnchor()
        }
    }

    // -----------------------------------------------------------------------
    // Activate Antigravity Window & Focus Management for Chinese Pinyin IME
    // -----------------------------------------------------------------------
    private func activateAntigravity() {
        for app in NSWorkspace.shared.runningApplications {
            if app.bundleIdentifier == "com.google.antigravity" ||
               (app.localizedName == "Antigravity" && app.bundleIdentifier?.contains("helper") != true) {
                if let url = app.bundleURL {
                    let cfg = NSWorkspace.OpenConfiguration()
                    cfg.activates = true
                    NSWorkspace.shared.openApplication(at: url, configuration: cfg, completionHandler: nil)
                }
                if #available(macOS 14.0, *) {
                    if NSApp.isActive {
                        NSApp.yieldActivation(to: app)
                    }
                    app.activate()
                } else {
                    app.activate(options: [.activateIgnoringOtherApps])
                }
                return
            }
        }
    }

    private func setInputFocusMode(_ active: Bool) {
        inputFocused = active
        if active {
            if let front = NSWorkspace.shared.frontmostApplication,
               front.processIdentifier != ProcessInfo.processInfo.processIdentifier {
                previousFrontApp = front
            }
            panel.ignoresMouseEvents = false
            if #available(macOS 14.0, *) {
                NSApp.activate()
            } else {
                NSApp.activate(ignoringOtherApps: true)
            }
            panel.makeKeyAndOrderFront(nil)
        } else {
            if let prev = previousFrontApp, !prev.isTerminated {
                if #available(macOS 14.0, *) {
                    NSApp.yieldActivation(to: prev)
                    prev.activate()
                } else {
                    prev.activate(options: [.activateIgnoringOtherApps])
                }
            } else {
                activateAntigravity()
            }
            previousFrontApp = nil
        }
    }

    // -----------------------------------------------------------------------
    // Canvas-Only Smooth Window Dragging
    // -----------------------------------------------------------------------
    private func handleMonitoredMouse(_ event: NSEvent) {
        guard possibleDrag else { return }
        if event.type == .leftMouseDragged {
            let cur = NSEvent.mouseLocation
            let dx = cur.x - dragStartMouse.x
            let dy = cur.y - dragStartMouse.y
            if !isDragging && hypot(dx, dy) > 5.0 {
                isDragging = true
                if !dragNotifiedJs {
                    dragNotifiedJs = true
                    webView.evaluateJavaScript("window.__petOverlay && window.__petOverlay.markDragged()", completionHandler: nil)
                }
            }
            if isDragging {
                panel.setFrameOrigin(NSPoint(x: dragStartOrigin.x + dx, y: dragStartOrigin.y + dy))
            }
        } else if event.type == .leftMouseUp {
            let wasDragging = isDragging
            possibleDrag = false
            isDragging = false
            dragNotifiedJs = false
            if wasDragging {
                persistDraggedPosition()
            }
        }
    }

    private func persistDraggedPosition() {
        var frame = panel.frame
        if prefs.attachMode == "antigravity", let agy = lastAgyFrame ?? findAntigravityWindowState()?.frame {
            prefs.offsetFromRight = Double(agy.maxX - frame.maxX)
            prefs.offsetFromBottom = Double(frame.minY - agy.minY)
        } else {
            // Gentle screen-edge magnetic snapping (within 24px of visible screen margins)
            let anchor = NSPoint(x: frame.midX, y: frame.minY + 40)
            if let scr = NSScreen.screens.first(where: { $0.frame.contains(anchor) }) ?? NSScreen.main {
                let vf = scr.visibleFrame
                let margin: CGFloat = 14
                let snapThreshold: CGFloat = 26
                if abs(frame.minX - vf.minX) < snapThreshold {
                    frame.origin.x = vf.minX + margin
                } else if abs(vf.maxX - frame.maxX) < snapThreshold {
                    frame.origin.x = vf.maxX - frame.width - margin
                }
                if abs(frame.minY - vf.minY) < snapThreshold {
                    frame.origin.y = vf.minY + margin
                }
                panel.setFrameOrigin(frame.origin)
            }
            prefs.desktopX = Double(frame.origin.x)
            prefs.desktopY = Double(frame.origin.y)
        }
        savePrefs()
    }

    // -----------------------------------------------------------------------
    // Multi-Monitor Safe CoreGraphics -> AppKit Antigravity Window Detection
    // -----------------------------------------------------------------------
    private func findAntigravityWindowState() -> (frame: NSRect, occluded: Bool)? {
        guard let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else {
            return nil
        }
        let primaryHeight = NSScreen.screens.first?.frame.height ?? 1080
        let selfPid = ProcessInfo.processInfo.processIdentifier

        var agyFrame: NSRect? = nil
        var windowsAbove: [NSRect] = []

        for info in list {
            let layer = (info[kCGWindowLayer as String] as? Int) ?? 0
            if layer != 0 { continue }
            let ownerPid = (info[kCGWindowOwnerPID as String] as? Int32) ?? 0
            if ownerPid == selfPid { continue }

            guard let boundsDict = info[kCGWindowBounds as String] as? [String: Any],
                  let cgRect = CGRect(dictionaryRepresentation: boundsDict as CFDictionary) else {
                continue
            }
            if cgRect.width < 120 || cgRect.height < 120 { continue }

            let appKitRect = NSRect(
                x: cgRect.origin.x,
                y: primaryHeight - cgRect.origin.y - cgRect.height,
                width: cgRect.width,
                height: cgRect.height
            )

            let owner = (info[kCGWindowOwnerName as String] as? String) ?? ""
            if owner == "Antigravity" && cgRect.width >= 320 && cgRect.height >= 220 {
                agyFrame = appKitRect
                break
            } else {
                windowsAbove.append(appKitRect)
            }
        }

        guard let frame = agyFrame else { return nil }

        let petRect = panel?.frame ?? NSRect(
            x: frame.maxX - 250,
            y: frame.minY + 14,
            width: 236,
            height: 258
        )
        // Check occlusion at bottom-center (where the pet stands)
        let anchorPt = NSPoint(x: petRect.midX, y: petRect.minY + 90)
        let occluded = windowsAbove.contains { $0.contains(anchorPt) }
        return (frame, occluded)
    }

    private func isPointOnAnyScreen(_ pt: NSPoint) -> Bool {
        NSScreen.screens.contains { $0.frame.contains(pt) }
    }

    private func defaultDesktopOrigin(size: NSSize) -> NSPoint {
        if let st = findAntigravityWindowState() {
            lastAgyFrame = st.frame
            let raw = NSRect(
                x: st.frame.maxX - size.width - CGFloat(prefs.offsetFromRight),
                y: st.frame.minY + CGFloat(prefs.offsetFromBottom),
                width: size.width,
                height: size.height
            )
            return clampHorizontallyToScreen(raw).origin
        }
        let screen = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1280, height: 800)
        return NSPoint(x: screen.maxX - size.width - 28, y: screen.minY + 18)
    }

    private func computeInitialOrigin(size: NSSize) -> NSPoint {
        if prefs.attachMode == "desktop" {
            if let dx = prefs.desktopX, let dy = prefs.desktopY {
                let anchor = NSPoint(x: CGFloat(dx) + size.width / 2, y: CGFloat(dy) + 40)
                if isPointOnAnyScreen(anchor) {
                    return NSPoint(x: dx, y: dy)
                }
            }
            return defaultDesktopOrigin(size: size)
        }
        return defaultDesktopOrigin(size: size)
    }

    private func ensureOnScreen() {
        guard panel != nil else { return }
        let frame = panel.frame
        let anchor = NSPoint(x: frame.midX, y: frame.minY + 40)
        if !isPointOnAnyScreen(anchor) {
            let screen = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1280, height: 800)
            let safeOrigin = NSPoint(x: screen.maxX - frame.width - 28, y: screen.minY + 18)
            panel.setFrameOrigin(safeOrigin)
        }
    }

    private func clampHorizontallyToScreen(_ rect: NSRect) -> NSRect {
        let mid = NSPoint(x: rect.midX, y: rect.minY + 40)
        guard let scr = NSScreen.screens.first(where: { $0.frame.contains(mid) }) ?? NSScreen.main else {
            return rect
        }
        let vf = scr.visibleFrame
        var nx = rect.origin.x
        if nx < vf.minX + 6 { nx = vf.minX + 6 }
        if nx + rect.width > vf.maxX - 6 { nx = vf.maxX - rect.width - 6 }
        return NSRect(x: nx, y: rect.origin.y, width: rect.width, height: rect.height)
    }

    private func applyDesiredSizeIfNeeded() {
        let desired = targetPanelSize()
        let old = panel.frame
        if abs(old.width - desired.width) > 1 || abs(old.height - desired.height) > 1 {
            // Keep bottom-center (pet feet!) locked at the exact same pixel when expanding upward!
            let nextRect = clampHorizontallyToScreen(NSRect(
                x: old.midX - desired.width / 2,
                y: old.minY,
                width: desired.width,
                height: desired.height
            ))
            resizeGraceUntil = Date().addingTimeInterval(0.32)
            panel.setFrame(nextRect, display: true)
            let syncJs = "window.__petOverlay && window.__petOverlay.syncBounds && window.__petOverlay.syncBounds()"
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.04) { [weak self] in
                self?.webView.evaluateJavaScript(syncJs, completionHandler: nil)
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.14) { [weak self] in
                self?.webView.evaluateJavaScript(syncJs, completionHandler: nil)
            }
        }
    }

    private func tickWindowAnchor() {
        guard !isDragging && !possibleDrag else { return }

        applyDesiredSizeIfNeeded()

        if prefs.attachMode == "desktop" {
            ensureOnScreen()
            if !panel.isVisible {
                panel.orderFrontRegardless()
            }
            return
        }

        if let st = findAntigravityWindowState() {
            lastAgyFrame = st.frame
            if !expanded {
                let rawOrigin = NSPoint(
                    x: st.frame.maxX - panel.frame.width - CGFloat(prefs.offsetFromRight),
                    y: st.frame.minY + CGFloat(prefs.offsetFromBottom)
                )
                let clamped = clampHorizontallyToScreen(NSRect(origin: rawOrigin, size: panel.frame.size))
                if abs(panel.frame.origin.x - clamped.origin.x) > 1.5 || abs(panel.frame.origin.y - clamped.origin.y) > 1.5 {
                    panel.setFrameOrigin(clamped.origin)
                }
            }
            let shouldShow = !st.occluded || menuOpen || expanded || inputFocused
            if shouldShow && !panel.isVisible {
                panel.orderFrontRegardless()
            } else if !shouldShow && panel.isVisible {
                panel.orderOut(nil)
            }
        } else {
            if panel.isVisible && !menuOpen && !inputFocused {
                panel.orderOut(nil)
            }
        }
    }

    // -----------------------------------------------------------------------
    // Global Mouse Gaze + Multi-Rect Click-Through
    // -----------------------------------------------------------------------
    private func tickPointerAndHitTest() {
        guard panel.isVisible else { return }

        let mouse = NSEvent.mouseLocation
        let frame = panel.frame
        let localX = mouse.x - frame.minX
        let localY = frame.maxY - mouse.y // CSS top-left coordinates

        if isDragging || possibleDrag || menuOpen || inputFocused || (expanded && Date() < resizeGraceUntil && frame.contains(mouse)) {
            if panel.ignoresMouseEvents { panel.ignoresMouseEvents = false }
        } else {
            let pt = CGPoint(x: localX, y: localY)
            let inside = interactiveRects.contains { $0.contains(pt) }
            let shouldIgnore = !inside
            if panel.ignoresMouseEvents != shouldIgnore {
                panel.ignoresMouseEvents = shouldIgnore
            }
        }

        let ix = Int(localX.rounded())
        let iy = Int(localY.rounded())
        if abs(ix - lastGazeX) >= 2 || abs(iy - lastGazeY) >= 2 {
            lastGazeX = ix
            lastGazeY = iy
            webView.evaluateJavaScript("window.__petOverlay && window.__petOverlay.setGlobalPointer(\(ix),\(iy))", completionHandler: nil)
        }
    }

    // -----------------------------------------------------------------------
    // JS -> Swift Bridge Messages
    // -----------------------------------------------------------------------
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "petOverlay",
              let body = message.body as? [String: Any],
              let msgType = body["type"] as? String else {
            return
        }

        switch msgType {
        case "beginPossibleDrag":
            possibleDrag = true
            isDragging = false
            dragNotifiedJs = false
            dragStartMouse = NSEvent.mouseLocation
            dragStartOrigin = panel.frame.origin
            panel.ignoresMouseEvents = false

        case "setExpanded":
            if let exp = body["expanded"] as? Bool {
                expanded = exp
                applyDesiredSizeIfNeeded()
            }

        case "focusInput":
            let active = (body["active"] as? Bool) ?? false
            setInputFocusMode(active)

        case "activateAntigravity":
            activateAntigravity()

        case "state":
            if let exp = body["expanded"] as? Bool {
                if expanded != exp {
                    expanded = exp
                    applyDesiredSizeIfNeeded()
                }
            }
            if let id = body["activePetId"] as? String { activePetId = id }
            if let sub = body["showSubagents"] as? Bool { showSubagents = sub }
            if let hc = body["hasCompanions"] as? Bool {
                if hasCompanions != hc {
                    hasCompanions = hc
                    applyDesiredSizeIfNeeded()
                }
            }
            if let rawRects = body["rects"] as? [[String: Any]] {
                let parsed: [CGRect] = rawRects.compactMap { r in
                    guard let x = r["x"] as? Double,
                          let y = r["y"] as? Double,
                          let w = r["w"] as? Double,
                          let h = r["h"] as? Double,
                          w > 4, h > 4 else { return nil }
                    return CGRect(x: x, y: y, width: w, height: h)
                }
                if !parsed.isEmpty {
                    interactiveRects = parsed
                }
            }
            if let rawPets = body["pets"] as? [[String: Any]] {
                pets = rawPets.compactMap { item in
                    guard let id = item["id"] as? String, let name = item["name"] as? String else { return nil }
                    return PetMenuItemInfo(id: id, name: name, source: (item["source"] as? String) ?? "builtin")
                }
            }
        default:
            break
        }
    }

    // -----------------------------------------------------------------------
    // Native Right-Click Context Menu (macOS SF Symbols)
    // -----------------------------------------------------------------------
    private func sfIcon(_ symbolName: String) -> NSImage? {
        if #available(macOS 11.0, *) {
            let cfg = NSImage.SymbolConfiguration(pointSize: 13, weight: .regular)
            let img = NSImage(systemSymbolName: symbolName, accessibilityDescription: nil)?
                .withSymbolConfiguration(cfg)
            img?.isTemplate = true
            return img
        }
        return nil
    }

    func petWebViewRequestContextMenu(with event: NSEvent) {
        menuOpen = true
        panel.ignoresMouseEvents = false

        let menu = NSMenu()
        menu.autoenablesItems = false

        let popItem = NSMenuItem(
            title: expanded ? t("收起会话横幅", "Collapse Banners") : t("展开会话横幅与快捷回复", "Expand Session Banners"),
            action: #selector(menuTogglePopover),
            keyEquivalent: ""
        )
        popItem.target = self
        popItem.image = sfIcon("bubble.left.and.bubble.right")
        menu.addItem(popItem)

        menu.addItem(.separator())

        let patItem = NSMenuItem(title: t("摸摸", "Pat"), action: #selector(menuPat), keyEquivalent: "")
        patItem.target = self
        patItem.image = sfIcon("heart")
        menu.addItem(patItem)

        let feedItem = NSMenuItem(title: t("投喂零食", "Drop Treat"), action: #selector(menuFeed), keyEquivalent: "")
        feedItem.target = self
        feedItem.image = sfIcon("cup.and.saucer")
        menu.addItem(feedItem)

        menu.addItem(.separator())

        let petMenuItem = NSMenuItem(title: t("切换伙伴", "Switch Companion"), action: nil, keyEquivalent: "")
        petMenuItem.image = sfIcon("pawprint")
        let petSub = NSMenu()
        for p in pets {
            let tag = p.source == "codex" ? " · Codex" : (p.source == "hatched" ? t(" · 已孵化", " · Hatched") : "")
            let mi = NSMenuItem(title: "\(p.name)\(tag)", action: #selector(menuSelectPet(_:)), keyEquivalent: "")
            mi.target = self
            mi.representedObject = p.id
            mi.state = (p.id == activePetId) ? .on : .off
            petSub.addItem(mi)
        }
        petMenuItem.submenu = petSub
        menu.addItem(petMenuItem)

        let sizeMenuItem = NSMenuItem(title: t("尺寸", "Size"), action: nil, keyEquivalent: "")
        sizeMenuItem.image = sfIcon("arrow.up.left.and.arrow.down.right")
        let sizeSub = NSMenu()
        for (key, zhLbl, enLbl) in [
            ("small", "小巧 (112px)", "Small"),
            ("medium", "标准 (146px)", "Medium"),
            ("large", "大号 (184px)", "Large"),
        ] {
            let mi = NSMenuItem(title: t(zhLbl, enLbl), action: #selector(menuSetSize(_:)), keyEquivalent: "")
            mi.target = self
            mi.representedObject = key
            mi.state = (prefs.size == key) ? .on : .off
            sizeSub.addItem(mi)
        }
        sizeMenuItem.submenu = sizeSub
        menu.addItem(sizeMenuItem)

        let modeMenuItem = NSMenuItem(title: t("窗口模式", "Window Mode"), action: nil, keyEquivalent: "")
        modeMenuItem.image = sfIcon("macwindow")
        let modeSub = NSMenu()

        let deskItem = NSMenuItem(title: t("全桌面常驻置顶（跨桌面可见）", "Always On Top (All Spaces)"), action: #selector(menuSetAttach(_:)), keyEquivalent: "")
        deskItem.target = self
        deskItem.representedObject = "desktop"
        deskItem.state = (prefs.attachMode == "desktop") ? .on : .off
        modeSub.addItem(deskItem)

        let attachItem = NSMenuItem(title: t("仅贴附 Antigravity 窗口", "Follow Antigravity Window Only"), action: #selector(menuSetAttach(_:)), keyEquivalent: "")
        attachItem.target = self
        attachItem.representedObject = "antigravity"
        attachItem.state = (prefs.attachMode == "antigravity") ? .on : .off
        modeSub.addItem(attachItem)

        modeSub.addItem(.separator())
        let resetItem = NSMenuItem(title: t("复位至右下角", "Reset to Bottom-Right"), action: #selector(menuResetPosition), keyEquivalent: "")
        resetItem.target = self
        modeSub.addItem(resetItem)

        modeMenuItem.submenu = modeSub
        menu.addItem(modeMenuItem)

        let subItem = NSMenuItem(title: t("显示子 Agent 伴宠", "Show Subagent Companions"), action: #selector(menuToggleSubagents), keyEquivalent: "")
        subItem.target = self
        subItem.image = sfIcon("person.2")
        subItem.state = showSubagents ? .on : .off
        menu.addItem(subItem)

        menu.addItem(.separator())

        let closeItem = NSMenuItem(title: t("关闭悬浮宠", "Hide Floating Pet"), action: #selector(menuQuit), keyEquivalent: "")
        closeItem.target = self
        closeItem.image = sfIcon("xmark.circle")
        menu.addItem(closeItem)

        NSMenu.popUpContextMenu(menu, with: event, for: webView)
        menuOpen = false
    }

    @objc private func menuTogglePopover() {
        webView.evaluateJavaScript("window.__petOverlay && window.__petOverlay.togglePopover()", completionHandler: nil)
    }

    @objc private func menuPat() {
        webView.evaluateJavaScript("window.__petOverlay && window.__petOverlay.pat()", completionHandler: nil)
    }

    @objc private func menuFeed() {
        webView.evaluateJavaScript("window.__petOverlay && window.__petOverlay.feed()", completionHandler: nil)
    }

    @objc private func menuSelectPet(_ sender: NSMenuItem) {
        guard let id = sender.representedObject as? String else { return }
        if let json = try? JSONSerialization.data(withJSONObject: [id]),
           let arr = String(data: json, encoding: .utf8) {
            webView.evaluateJavaScript("window.__petOverlay && window.__petOverlay.selectPet((\(arr))[0])", completionHandler: nil)
        }
    }

    @objc private func menuSetSize(_ sender: NSMenuItem) {
        guard let sz = sender.representedObject as? String else { return }
        prefs.size = sz
        savePrefs()
        webView.evaluateJavaScript("window.__petOverlay && window.__petOverlay.setSize('\(sz)')", completionHandler: nil)
        applyDesiredSizeIfNeeded()
    }

    @objc private func menuSetAttach(_ sender: NSMenuItem) {
        guard let mode = sender.representedObject as? String else { return }
        prefs.prefsVersion = 2
        prefs.attachMode = mode
        if mode == "desktop" {
            prefs.desktopX = Double(panel.frame.origin.x)
            prefs.desktopY = Double(panel.frame.origin.y)
        }
        savePrefs()
        tickWindowAnchor()
        if mode == "desktop" {
            panel.orderFrontRegardless()
        }
    }

    @objc private func menuResetPosition() {
        prefs.offsetFromRight = 36
        prefs.offsetFromBottom = 14
        if prefs.attachMode == "desktop" {
            let screen = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1280, height: 800)
            let origin = NSPoint(x: screen.maxX - panel.frame.width - 28, y: screen.minY + 18)
            prefs.desktopX = Double(origin.x)
            prefs.desktopY = Double(origin.y)
            panel.setFrameOrigin(origin)
            panel.orderFrontRegardless()
        }
        savePrefs()
        tickWindowAnchor()
    }

    @objc private func menuToggleSubagents() {
        let next = !showSubagents
        showSubagents = next
        webView.evaluateJavaScript("window.__petOverlay && window.__petOverlay.toggleSubagents(\(next ? "true" : "false"))", completionHandler: nil)
        applyDesiredSizeIfNeeded()
    }

    @objc private func menuQuit() {
        NSApp.terminate(nil)
    }
}

// ---------------------------------------------------------------------------
// CLI Entrypoint
// ---------------------------------------------------------------------------
var argUrl = ""
var argDataDir = NSHomeDirectory() + "/.gemini/antigravity/sidecar_data/antigravity-pet/pet/data"
var argParentPid: Int32 = 0
var argLang = Locale.preferredLanguages.first?.lowercased().hasPrefix("zh") == true ? "zh" : "en"

let args = CommandLine.arguments
var idx = 1
while idx < args.count {
    let a = args[idx]
    if a == "--url", idx + 1 < args.count { argUrl = args[idx + 1]; idx += 2; continue }
    if a == "--data-dir", idx + 1 < args.count { argDataDir = args[idx + 1]; idx += 2; continue }
    if a == "--parent-pid", idx + 1 < args.count { argParentPid = Int32(args[idx + 1]) ?? 0; idx += 2; continue }
    if a == "--lang", idx + 1 < args.count { argLang = args[idx + 1]; idx += 2; continue }
    idx += 1
}

if argUrl.isEmpty {
    fputs("Usage: antigravity-pet-overlay --url <http://127.0.0.1:PORT/?token=...&overlay=1>\n", stderr)
    exit(2)
}

let app = NSApplication.shared
let delegate = PetOverlayApp(
    baseUrl: argUrl,
    dataDir: argDataDir,
    parentPid: argParentPid,
    isChinese: argLang.lowercased().hasPrefix("zh")
)
app.delegate = delegate
app.run()
