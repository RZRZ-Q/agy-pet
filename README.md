<div align="center">

<img src="assets/logo.svg" width="84" height="84" alt="Antigravity Pet Logo" />

# Antigravity Pet

**Codex-style frameless floating companion, multi-session monitor & pixel Swarm terrarium for Google Antigravity App.**

[![Version](https://img.shields.io/badge/version-0.5.0-3b82f6.svg)](plugin.json)
[![Platform](https://img.shields.io/badge/Antigravity-Official%20Plugin-10b981.svg)](plugin.json)
[![Zero Patch](https://img.shields.io/badge/Host%20Patching-Zero-8b5cf6.svg)](#architecture)
[![License: MIT](https://img.shields.io/badge/License-MIT-f59e0b.svg)](LICENSE)

English | **[简体中文](./README.zh-CN.md)**

</div>

---

## ✨ Features

- **🪟 Codex-Style Frameless Transparent Floating Mode (macOS)**
  - Pop out a native borderless, 100% transparent macOS overlay (`NSPanel` + `WKWebView`, ~160 KB zero-dependency Swift binary) that stays visible across all macOS Spaces & full-screen apps (or optionally follows only the Antigravity window).
  - **Smooth Continuous Zoom (`60%–165%`)**: Pinch-to-zoom on your trackpad, hold `⌘` + scroll wheel over the floating pet, pick from the macOS right-click menu, or drag the live Wardrobe size slider — anchored rock-steady at the pet's feet.
  - **Desktop Power-User Controls (Zero TCC Permissions)**: Global Carbon hotkeys (**`⌃⌥P`** show/hide, **`⌃⌥K`** quick compose/reply, **`⌃⌥M`** Mini Capsule Mode), a compact Dynamic-Island **Mini Capsule**, and **Screen Edge-Docking Peek** (drag past the left/right screen wall to tuck half-hidden and slide out smoothly on hover).
  - **Transparent Click-Through & 16-Angle Gaze**: Empty pixels pass clicks straight through; follows your cursor smoothly with ergonomic anti-head-bowing pitch softening and automatic breathing return.
- **📊 Codex-Style Stacked & Expandable Banners + 3-Action Pill Dock**
  - Connects to Antigravity's official `ConversationService` + real-time lifecycle hooks to float ultra-clean Codex-style stacked banners right above your pet (`Title` + live activity, peeking depth layers, swipe-to-dismiss & `+N` stack indicator) and a 3-action pill dock below (`[ ✎ | ılı | ∧ ]`).
  - **Proactive Status Alerts**: Promotes completed, waiting-for-input, errored, or subagent transitions to the top of the stack (persistent `waiting`/`error` banners, hover-pause auto-dismiss, 2.5s batch completion coalescing).
  - **Fan-Out Expansion, New Task / Quick Reply & `<5ms` Jump**: Click the stacked banner or `∧` to fan out independent floating cards upward; jump directly to any main session or subagent (`toggleConversation` via SSE + poll-fallback bridge), start a brand-new background task (`agentapi new-conversation`), or reply inline with full CJK IME support.
- **🎨 Full Codex Pets Compatibility (v1 & v2)**
  - Automatically discovers `~/.codex/pets/*/pet.json` + `spritesheet.webp`/`.png` (both `8×9` v1 and `8×11` v2 `192×208` cell layouts), with automatic alpha-channel frame counting and 16-direction gaze rows.
- **🐾 4 Built-In Pixel Companions, Live Visual Wardrobe & Multi-Agent Swarm**
  - Ships offline with **Mochi** (Calico Cat), **Bibo** (Astro-Bot), **Kuro** (Shiba Inu), and **Pip** (Penguin), 4 atmospheric stages (`Studio` / `Desk` / `Sakura` / `Night`), a 2-column live `<canvas>` thumbnail pet gallery, native macOS SF Symbols context menu, physics treats, XP progression, and flanking mini-pets for active Subagents & `/swarm` workers.
- **🥚 AI Pet Hatching (`/hatch-pet` Skill)**
  - Describe any character in chat (or from the Wardrobe drawer) to generate and pack a transparent Codex-compatible spritesheet + `pet.json` automatically.
- **🛡️ 100% Official Plugin Architecture (Zero Host Patching)**
  - Uses only `plugin.json`, read-only `hooks.json` (`PreToolUse` intentionally omitted so tool approvals are never touched), `sidecars/pet`, and `skills/hatch-pet` — survives every Antigravity update cleanly.

---

## 🚀 Installation

### Option 1: One-Line Install via Antigravity CLI (`agy`)

```bash
agy plugin install https://github.com/RZRZ-Q/antigravity-pet
```

### Option 2: Git Clone & Symlink (Live Hot-Reload)

Clone the repository and symlink it into Antigravity's global plugins directory (hot-loaded live without restarting Antigravity):

```bash
git clone https://github.com/RZRZ-Q/antigravity-pet.git
mkdir -p ~/.gemini/config/plugins
ln -sfn "$(pwd)/antigravity-pet" ~/.gemini/config/plugins/antigravity-pet
```

### Quick Start
1. Click **`+`** in Antigravity's right-hand auxiliary pane and select **Pet**.
2. Click **Float (`悬浮`)** in the Pet topbar to pop out the transparent floating companion onto your Antigravity window corner (you can close the auxiliary pane afterward — Antigravity keeps the background jump bridge alive automatically).
3. Click the **stacked banner** above your pet (or **`∧`** on the bottom `[ ✎ | ılı | ∧ ]` dock) to fan out all active sessions, jump to any session/subagent, or click **`✎`** to quick-reply inline; **right-click** the pet for the native macOS SF Symbols menu.

> **Requirements**: Node.js 20+. On macOS, Xcode Command Line Tools (`swiftc`) auto-compiles the native ~150 KB transparent overlay on first launch. Optional `/hatch-pet` spritesheet packing uses Python 3 + `Pillow` (`pip install pillow`).

---

## 🏗️ Architecture

```text
antigravity-pet/
├── plugin.json                     # Official Antigravity plugin manifest
├── hooks.json                      # Read-only lifecycle hooks (SessionStart, PreInvocation, PostToolUse, Stop)
├── hooks/record-event.mjs          # <15ms zero-dep hook state recorder -> PLUGIN_DATA/hook_state.json
├── sidecars/pet/
│   ├── sidecar.json                # Official Aux Pane Web UI sidecar config
│   ├── main.mjs                    # Loopback server: Codex discovery, ConversationService, alerts, SSE bridge
│   └── public/                     # Zero-dep HiDPI Canvas terrarium, Codex v1/v2 renderer, session popover
├── native/macos/PetOverlay.swift   # Native macOS frameless transparent NSPanel + WKWebView + IME focus bridge
├── skills/hatch-pet/               # /hatch-pet AI pet generator skill + Pillow spritesheet packer
├── scripts/floating-pet.mjs        # Standalone CLI launcher for floating overlay mode
└── test/smoke.mjs                  # Automated hook + HTTP/Auth + Codex pet + persistence smoke tests
```

---

## 🧪 Development & Testing

```bash
node test/smoke.mjs
```

---

## 📄 License

[MIT](./LICENSE) © RZRZ-Q
