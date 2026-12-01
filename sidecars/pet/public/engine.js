/**
 * Interactive Pixel Terrarium & Multi-Agent Swarm Engine.
 *
 * Manages:
 * - Main pet roaming, 16-angle mouse gaze tracking, mood animations, animated Codex speech bubbles
 * - Subagent / Swarm companion pets (floating glass nameplates, live mood dots, click-to-open chat)
 * - Bouncing physics treats with dynamic floor contact shadows
 * - Soft radial contact shadows + 4 curated atmospheric backdrops (minimal / desk / garden / night)
 */
(function (scope) {
  const { CodexSpriteSheet, drawProceduralPet } = scope.PetSprites;

  const TREAT_ICONS = ['🍙', '☕', '🍪', '🍜', '🍓', '🧁'];

  const MOOD_DOT_COLORS = {
    working: '#34d399',
    review: '#60a5fa',
    waiting: '#fbbf24',
    jumping: '#c084fc',
    waving: '#f472b6',
    failed: '#f87171',
    sleeping: '#94a3b8',
    idle: '#71717a',
  };

  class PetTerrarium {
    constructor(canvas, { onPatMain, onDoubleClickMain, onHoverMainChange, onEatTreat, onClickCompanion, onOverlayPointerDown, onSpriteLoaded } = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.onPatMain = onPatMain;
      this.onDoubleClickMain = onDoubleClickMain;
      this.onHoverMainChange = onHoverMainChange;
      this.onEatTreat = onEatTreat;
      this.onClickCompanion = onClickCompanion;
      this.onOverlayPointerDown = onOverlayPointerDown;
      this.onSpriteLoaded = onSpriteLoaded;
      this.dragMoved = false;
      this._patClickTimer = null;
      this._hoveredMain = false;

      this.width = 320;
      this.height = 240;
      this.dpr = window.devicePixelRatio || 1;
      this.isDark = true;
      this.scene = 'minimal';
      this.overlayMode = false;
      this.overlaySize = 'medium';
      this.petScale = 1.0;
      this.hostBg = '';
      this.suppressActivityBubble = false;

      this.spriteCache = new Map(); // petId -> CodexSpriteSheet
      this.petsById = new Map();
      this.hasHydratedPet = false;
      this.hasHydratedCompanions = false;

      // Main pet physics state
      this.main = {
        petId: 'builtin:mochi',
        x: null,
        y: 180,
        vx: 0,
        facing: 1,
        targetX: null,
        roamCooldown: 2.2,
        liveMood: 'idle',
        overrideMood: null,
        transientMood: null,
        transientUntil: 0,
        bubbleText: '',
        bubbleUntil: 0,
        bubbleStartSec: 0,
        lastBubbleKey: '',
        activity: '',
      };

      // Subagent / Swarm companion actors
      this.companions = [];
      this.hoveredCompanion = null;

      // Interactive entities
      this.treats = [];
      this.particles = [];
      this.ambient = [];

      this.pointer = { x: 0, y: 0, inside: false, globalActive: false, lastMoveSec: -10, lastGazeIdx: -1 };
      this.timeSec = 0;
      this.lastTs = 0;
      this.rafId = null;

      this.#bindEvents();
      this.#initAmbient();
      this.resize();
      this.start();
    }

    #initAmbient() {
      this.ambient = [];
      for (let i = 0; i < 28; i++) {
        this.ambient.push({
          x: Math.random(),
          y: Math.random(),
          s: 0.55 + Math.random() * 1.35,
          phase: Math.random() * Math.PI * 2,
          speed: 0.018 + Math.random() * 0.036,
          tilt: Math.random() * Math.PI,
        });
      }
    }

    #bindEvents() {
      this.canvas.addEventListener('pointermove', (e) => {
        const r = this.canvas.getBoundingClientRect();
        const nx = e.clientX - r.left;
        const ny = e.clientY - r.top;
        if (Math.hypot(nx - this.pointer.x, ny - this.pointer.y) >= 1.5) {
          this.pointer.lastMoveSec = this.timeSec;
        }
        this.pointer.x = nx;
        this.pointer.y = ny;
        this.pointer.inside = true;
        this.hoveredCompanion = this.#hitTestCompanion(this.pointer.x, this.pointer.y);
        const hitMain = !this.hoveredCompanion && this.#hitTestMain(this.pointer.x, this.pointer.y);
        if (hitMain !== this._hoveredMain) {
          this._hoveredMain = hitMain;
          this.onHoverMainChange?.(hitMain);
        }
        this.canvas.style.cursor = this.hoveredCompanion || hitMain ? 'pointer' : 'default';
      });

      this.canvas.addEventListener('pointerleave', () => {
        this.pointer.inside = false;
        this.hoveredCompanion = null;
        if (this._hoveredMain) {
          this._hoveredMain = false;
          this.onHoverMainChange?.(false);
        }
        this.canvas.style.cursor = 'default';
      });

      this.canvas.addEventListener('pointerdown', (e) => {
        if (e.button === 0 && this.overlayMode) {
          this.dragMoved = false;
          this.onOverlayPointerDown?.(e);
        }
      });

      this.canvas.addEventListener('dblclick', (e) => {
        if (this.dragMoved) return;
        const r = this.canvas.getBoundingClientRect();
        const cx = e.clientX - r.left;
        const cy = e.clientY - r.top;
        if (this.#hitTestMain(cx, cy)) {
          clearTimeout(this._patClickTimer);
          this._patClickTimer = null;
          this.triggerTransient('jumping', 0.9, '');
          this.spawnHaloParticles(this.main.x, this.mainFootY() - 78, 'sparkle', 4);
          this.onDoubleClickMain?.();
        }
      });

      this.canvas.addEventListener('click', (e) => {
        if (this.dragMoved) {
          this.dragMoved = false;
          return;
        }
        const r = this.canvas.getBoundingClientRect();
        const cx = e.clientX - r.left;
        const cy = e.clientY - r.top;

        // 1. Check companion click FIRST -> jump to subagent conversation
        const sub = this.#hitTestCompanion(cx, cy);
        if (sub) {
          this.spawnParticles(sub.x, this.floorY() - 32, '✦', 3);
          this.onClickCompanion?.(sub);
          return;
        }

        // 2. Check main pet click -> pat (briefly debounced so double-click jumps cleanly without fake pat)
        if (this.#hitTestMain(cx, cy)) {
          clearTimeout(this._patClickTimer);
          this._patClickTimer = setTimeout(() => {
            this._patClickTimer = null;
            this.triggerPat();
            this.onPatMain?.();
          }, 210);
          return;
        }

        // 3. Clicking empty floor nudges pet to walk over
        if (!this.overlayMode && this.effectiveMainMood() === 'idle') {
          this.main.targetX = Math.max(46, Math.min(this.width - 46, cx));
          this.main.roamCooldown = 3.5;
        }
      });
    }

    markDragged() {
      this.dragMoved = true;
    }

    floorY() {
      if (this.overlayMode) return Math.round(this.height * 0.91);
      return Math.round(this.height * 0.72);
    }

    mainFootY() {
      if (this.overlayMode) return this.floorY() + 4;
      return Math.min(this.height - 16, this.floorY() + Math.round(this.height * 0.11));
    }

    mainScale() {
      const pet = this.petsById.get(this.main.petId);
      const sc = this.petScale || 1.0;
      if (this.overlayMode) {
        if (pet?.kind === 'spritesheet') {
          const desired = 146 * sc;
          const targetH = Math.min(desired, this.height * 0.94);
          return targetH / 208;
        }
        return Math.min(2.15, Math.max(0.7, 1.24 * sc));
      }
      const compact = this.height < 210 || this.width < 260;
      if (pet?.kind === 'spritesheet') {
        const base = compact ? Math.min(104, this.height * 0.60) : Math.min(168, this.height * 0.62);
        const targetH = Math.min(this.height * 0.88, Math.max(66, base * sc));
        return targetH / 208;
      }
      const baseProc = compact ? 0.86 : Math.min(1.32, Math.max(0.92, this.height / 230));
      return Math.min(1.9, Math.max(0.58, baseProc * sc));
    }

    setSuppressActivityBubble(on) {
      this.suppressActivityBubble = Boolean(on);
    }

    setOverlayMode(on, size = 'medium', scale = null) {
      this.overlayMode = Boolean(on);
      if (size) this.overlaySize = size;
      if (Number.isFinite(Number(scale))) {
        this.setScale(Number(scale));
      } else if (size) {
        this.setOverlaySize(size);
      }
      this.main.x = this.width * 0.5;
      this.resize();
    }

    setScale(scale) {
      const n = Number(scale);
      if (!Number.isFinite(n)) return;
      this.petScale = Math.round(Math.min(1.65, Math.max(0.6, n)) * 100) / 100;
      this.overlaySize = this.petScale < 0.88 ? 'small' : (this.petScale > 1.15 ? 'large' : 'medium');
    }

    setOverlaySize(size) {
      if (size === 'small') this.setScale(0.78);
      else if (size === 'large') this.setScale(1.26);
      else if (size === 'medium') this.setScale(1.0);
    }

    setGlobalPointer(localX, localY) {
      if (Math.hypot(localX - this.pointer.x, localY - this.pointer.y) >= 4) {
        this.pointer.lastMoveSec = this.timeSec;
      }
      this.pointer.x = localX;
      this.pointer.y = localY;
      this.pointer.globalActive = true;
    }

    getMainHitbox() {
      const fy = this.mainFootY();
      const pet = this.petsById.get(this.main.petId);
      const scale = this.mainScale();
      const h = pet?.kind === 'spritesheet' ? Math.round(188 * scale) : Math.round(78 * scale);
      const w = pet?.kind === 'spritesheet' ? Math.round(118 * scale) : Math.round(74 * scale);
      return {
        x: Math.max(0, Math.round(this.main.x - w / 2)),
        y: Math.max(0, Math.round(fy - h)),
        w,
        h: Math.min(this.height, h + 10),
      };
    }

    #hitTestMain(px, py) {
      const hb = this.getMainHitbox();
      return px >= hb.x && px <= hb.x + hb.w && py >= hb.y && py <= hb.y + hb.h;
    }

    #companionSlotLayout(index) {
      const compact = this.width < 355 || this.overlayMode;
      // Keep companions firmly ON the floor surface in sidecar mode (never floating above horizon!)
      const slots = this.overlayMode
        ? [
            { xFrac: 0.16, yOff: -6 },
            { xFrac: 0.84, yOff: -6 },
          ]
        : (compact
            ? [
                { xFrac: 0.16, yOff: 14 },
                { xFrac: 0.84, yOff: 14 },
              ]
            : [
                { xFrac: 0.14, yOff: 18 },
                { xFrac: 0.86, yOff: 18 },
                { xFrac: 0.29, yOff: 8 },
                { xFrac: 0.71, yOff: 8 },
              ]);
      const s = slots[index % slots.length];
      return {
        homeX: Math.max(32, Math.min(this.width - 32, this.width * s.xFrac)),
        yOff: s.yOff,
        scale: compact ? 0.50 : (index >= 2 ? 0.52 : 0.58),
      };
    }

    #visibleCompanions() {
      const cap = (this.width < 355 || this.overlayMode) ? 2 : 4;
      return this.companions.slice(0, cap);
    }

    #hitTestCompanion(px, py) {
      const fy = this.floorY();
      for (const c of this.#visibleCompanions()) {
        const cy = fy + (c.yOff ?? -16);
        const pillHalfW = c._pillW ? c._pillW / 2 + 4 : 44;
        if (Math.abs(px - c.x) <= Math.max(30, pillHalfW) && py >= cy - 56 && py <= cy + 24) {
          return c;
        }
      }
      return null;
    }

    resize() {
      const r = this.canvas.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      const wasInit = this.main.x === null;
      this.width = r.width;
      this.height = r.height;
      this.dpr = Math.min(2, window.devicePixelRatio || 1);
      this.canvas.width = Math.round(this.width * this.dpr);
      this.canvas.height = Math.round(this.height * this.dpr);
      this.main.x = wasInit
        ? this.width * 0.5
        : Math.max(46, Math.min(this.width - 46, this.main.x));
      this.main.y = this.mainFootY();
      for (let i = 0; i < this.companions.length; i++) {
        const layout = this.#companionSlotLayout(i);
        this.companions[i].homeX = layout.homeX;
        this.companions[i].yOff = layout.yOff;
        this.companions[i].scale = layout.scale;
        this.companions[i].x = layout.homeX;
      }
    }

    setTheme(isDark, hostBg = '') {
      this.isDark = Boolean(isDark);
      this.hostBg = hostBg || '';
    }

    setScene(scene) {
      this.scene = scene || 'minimal';
    }

    setPetsCatalog(pets, tokenUrlFn) {
      this.petsById.clear();
      for (const p of pets || []) {
        this.petsById.set(p.id, p);
        if (p.kind === 'spritesheet' && !this.spriteCache.has(p.id)) {
          this.spriteCache.set(
            p.id,
            new CodexSpriteSheet(p, tokenUrlFn(p.sheetUrl), () => {
              this.onSpriteLoaded?.(p.id);
            })
          );
        }
      }
    }

    /**
     * Render a crisp HiDPI thumbnail of any pet (Codex spritesheet or procedural pixel art)
     * onto a small preview canvas inside the Wardrobe gallery.
     */
    renderPetThumbnail(targetCanvas, petMeta) {
      if (!targetCanvas || !petMeta) return;
      const cssW = 64;
      const cssH = 64;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (targetCanvas.width !== Math.round(cssW * dpr)) {
        targetCanvas.width = Math.round(cssW * dpr);
        targetCanvas.height = Math.round(cssH * dpr);
      }
      const ctx = targetCanvas.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, cssW, cssH);

      if (petMeta.kind === 'spritesheet') {
        const sheet = this.spriteCache.get(petMeta.id);
        if (sheet && sheet.loaded && !sheet.error) {
          const scale = 60 / Math.max(1, sheet.cellH);
          sheet.draw(ctx, {
            x: cssW / 2,
            y: cssH - 2,
            scale,
            state: 'idle',
            timeSec: 0,
            gazeAngle: null,
          });
          ctx.restore();
          return;
        }
      }

      drawProceduralPet(ctx, {
        species: petMeta.species || 'cat',
        x: cssW / 2,
        y: cssH - 8,
        scale: 0.74,
        state: 'idle',
        facing: 1,
        timeSec: 0,
      });
      ctx.restore();
    }

    /**
     * Render a crisp 22x22 CSS (44x44 Retina) head/portrait avatar for Mini Capsule mode.
     */
    renderMiniAvatar(targetCanvas, petMeta) {
      if (!targetCanvas || !petMeta) return;
      const cssW = 22;
      const cssH = 22;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (targetCanvas.width !== Math.round(cssW * dpr)) {
        targetCanvas.width = Math.round(cssW * dpr);
        targetCanvas.height = Math.round(cssH * dpr);
      }
      const ctx = targetCanvas.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, cssW, cssH);

      if (petMeta.kind === 'spritesheet') {
        const sheet = this.spriteCache.get(petMeta.id);
        if (sheet && sheet.loaded && !sheet.error) {
          const scale = 30 / Math.max(1, sheet.cellH);
          sheet.draw(ctx, {
            x: cssW / 2,
            y: cssH + 8,
            scale,
            state: 'idle',
            timeSec: 0,
            gazeAngle: null,
          });
          ctx.restore();
          return;
        }
      }

      drawProceduralPet(ctx, {
        species: petMeta.species || 'cat',
        x: cssW / 2,
        y: cssH - 1,
        scale: 0.34,
        state: 'idle',
        facing: 1,
        timeSec: 0,
      });
      ctx.restore();
    }

    setActivePet(petId, { silent = false } = {}) {
      const isFirst = !this.hasHydratedPet;
      this.hasHydratedPet = true;
      if (this.main.petId !== petId) {
        this.main.petId = petId;
        if (!isFirst && !silent) {
          this.triggerTransient('waving', 2.2, scope.PetI18n?.pick('bubblePat') || 'Ready');
          this.spawnHaloParticles(this.main.x, this.mainFootY() - 62, 'sparkle', 5);
        }
      }
    }

    setLiveMood(mood, activity = '') {
      const prev = this.main.liveMood;
      this.main.liveMood = mood || 'idle';
      this.main.activity = activity || '';
      if (this.hasHydratedPet && mood !== prev && mood === 'jumping') {
        this.spawnHaloParticles(this.main.x, this.mainFootY() - 72, 'sparkle', 6);
      } else if (this.hasHydratedPet && mood !== prev && mood === 'waving') {
        this.spawnHaloParticles(this.main.x, this.mainFootY() - 68, 'sparkle', 4);
      }
    }

    setOverrideMood(mood) {
      this.main.overrideMood = mood || null;
      if (mood) {
        this.main.targetX = null;
      }
    }

    syncCompanions(list) {
      const existing = new Map(this.companions.map((c) => [c.conversationId, c]));
      const next = [];
      const ordered = [...(list || [])].sort((a, b) => Number(Boolean(b.active)) - Number(Boolean(a.active)));
      const n = ordered.length;
      for (let i = 0; i < n; i++) {
        const item = ordered[i];
        const prev = existing.get(item.conversationId);
        const layout = this.#companionSlotLayout(i);
        if (prev) {
          prev.role = item.role;
          prev.mood = item.mood || 'idle';
          prev.activity = item.activity || '';
          prev.active = Boolean(item.active);
          prev.homeX = layout.homeX;
          prev.yOff = layout.yOff;
          prev.scale = layout.scale;
          next.push(prev);
        } else {
          next.push({
            conversationId: item.conversationId,
            role: item.role,
            petId: item.petId || 'builtin:bibo',
            mood: item.mood || 'idle',
            activity: item.activity || '',
            active: Boolean(item.active),
            homeX: layout.homeX,
            yOff: layout.yOff,
            scale: layout.scale,
            x: layout.homeX,
            targetX: null,
            facing: layout.homeX < this.width * 0.5 ? 1 : -1,
            roamCd: 1.5 + Math.random() * 3,
          });
          if (this.hasHydratedCompanions) {
            this.spawnHaloParticles(layout.homeX, this.floorY() + layout.yOff - 32, 'sparkle', 3);
          }
        }
      }
      this.hasHydratedCompanions = true;
      this.companions = next;
    }

    triggerTransient(mood, durationSec, bubbleText = '') {
      this.main.transientMood = mood;
      this.main.transientUntil = this.timeSec + durationSec;
      if (bubbleText) {
        this.main.bubbleText = bubbleText;
        this.main.bubbleStartSec = this.timeSec;
        this.main.bubbleUntil = this.timeSec + Math.max(2.4, durationSec);
      }
    }

    triggerPat() {
      const msg = scope.PetI18n?.pick('bubblePat') || 'Hehe ♡';
      this.triggerTransient('waving', 2.2, msg);
      this.spawnHaloParticles(this.main.x, this.mainFootY() - 78, 'heart', 5);
    }

    dropTreat() {
      const x = 44 + Math.random() * Math.max(40, this.width - 88);
      const icon = TREAT_ICONS[Math.floor(Math.random() * TREAT_ICONS.length)];
      this.treats.push({
        x,
        y: 28,
        vx: (Math.random() - 0.5) * 65,
        vy: -30,
        icon,
        eaten: false,
      });
    }

    spawnParticles(x, y, kind = 'sparkle', count = 4) {
      this.spawnHaloParticles(x, y, kind === '♡' ? 'heart' : 'sparkle', count);
    }

    spawnHaloParticles(x, y, kind = 'sparkle', count = 4) {
      for (let i = 0; i < count; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const offsetX = side * (22 + Math.random() * 20);
        const offsetY = (Math.random() - 0.6) * 20;
        this.particles.push({
          x: x + offsetX,
          y: y + offsetY,
          vx: side * (12 + Math.random() * 18),
          vy: -26 - Math.random() * 24,
          kind,
          size: 3.2 + Math.random() * 1.8,
          life: 0,
          maxLife: 0.95 + Math.random() * 0.4,
        });
      }
    }

    effectiveMainMood() {
      if (this.main.overrideMood) return this.main.overrideMood;
      if (this.main.transientMood && this.timeSec < this.main.transientUntil) {
        return this.main.transientMood;
      }
      return this.main.liveMood || 'idle';
    }

    start() {
      if (this.rafId) return;
      const tick = (ts) => {
        if (!this.lastTs) this.lastTs = ts;
        const dt = Math.min(0.05, (ts - this.lastTs) / 1000);
        this.lastTs = ts;
        this.timeSec += dt;
        this.#update(dt);
        this.#render();
        this.rafId = requestAnimationFrame(tick);
      };
      this.rafId = requestAnimationFrame(tick);
    }

    stop() {
      if (this.rafId) cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    #update(dt) {
      const fy = this.mainFootY();
      this.main.y = fy;

      // 1. Update bouncing treats
      for (const tr of this.treats) {
        tr.vy += 420 * dt;
        tr.x += tr.vx * dt;
        tr.y += tr.vy * dt;
        if (tr.x < 24) { tr.x = 24; tr.vx = Math.abs(tr.vx) * 0.6; }
        if (tr.x > this.width - 24) { tr.x = this.width - 24; tr.vx = -Math.abs(tr.vx) * 0.6; }
        if (tr.y >= fy - 6) {
          tr.y = fy - 6;
          tr.vy = -Math.abs(tr.vy) * 0.45;
          tr.vx *= 0.78;
          if (Math.abs(tr.vy) < 18) tr.vy = 0;
        }
      }

      // 2. Main pet movement
      const activeTreat = this.treats.find((tr) => !tr.eaten);
      const baseMood = this.effectiveMainMood();

      if (activeTreat && !this.main.overrideMood) {
        const dx = activeTreat.x - this.main.x;
        if (Math.abs(dx) < 22 && Math.abs(activeTreat.y - (fy - 6)) < 36) {
          activeTreat.eaten = true;
          const msg = scope.PetI18n?.pick('bubbleFeed') || 'Yum!';
          this.triggerTransient('jumping', 2.2, msg);
          this.spawnParticles(activeTreat.x, fy - 42, '♡', 5);
          this.onEatTreat?.();
        } else {
          const speed = 130;
          const stepX = Math.sign(dx) * Math.min(Math.abs(dx), speed * dt);
          this.main.x += stepX;
          this.main.facing = dx >= 0 ? 1 : -1;
          this.main.vx = stepX / Math.max(0.001, dt);
        }
      } else if (baseMood === 'idle') {
        if (this.overlayMode) {
          const homeX = this.width * 0.5;
          const dx = homeX - this.main.x;
          if (Math.abs(dx) > 2) {
            const stepX = Math.sign(dx) * Math.min(Math.abs(dx), 64 * dt);
            this.main.x += stepX;
            this.main.facing = dx >= 0 ? 1 : -1;
            this.main.vx = stepX / Math.max(0.001, dt);
          } else {
            this.main.x = homeX;
            this.main.vx = 0;
          }
        } else if (this.main.targetX !== null) {
          const dx = this.main.targetX - this.main.x;
          if (Math.abs(dx) < 4) {
            this.main.targetX = null;
            this.main.vx = 0;
            this.main.roamCooldown = 3 + Math.random() * 4;
          } else {
            const speed = 58;
            const stepX = Math.sign(dx) * Math.min(Math.abs(dx), speed * dt);
            this.main.x += stepX;
            this.main.facing = dx >= 0 ? 1 : -1;
            this.main.vx = stepX / Math.max(0.001, dt);
          }
        } else {
          this.main.vx = 0;
          this.main.roamCooldown -= dt;
          if (this.main.roamCooldown <= 0 && !this.pointer.inside) {
            this.main.targetX = 54 + Math.random() * Math.max(30, this.width - 108);
            this.main.roamCooldown = 4 + Math.random() * 5;
          }
        }
      } else {
        this.main.vx = 0;
      }

      this.treats = this.treats.filter((tr) => !tr.eaten);

      // 3. Companion subagent pets gentle roaming strictly within wing slot
      for (const c of this.companions) {
        const home = c.homeX ?? c.x;
        const roamSpan = this.width < 310 ? 8 : 14;
        if (c.mood === 'idle') {
          if (c.targetX !== null) {
            const dx = c.targetX - c.x;
            if (Math.abs(dx) < 2) {
              c.targetX = null;
              c.roamCd = 3 + Math.random() * 4;
            } else {
              c.x += Math.sign(dx) * Math.min(Math.abs(dx), 26 * dt);
              c.facing = dx >= 0 ? 1 : -1;
            }
          } else {
            c.roamCd -= dt;
            if (c.roamCd <= 0) {
              c.targetX = home + (Math.random() * 2 - 1) * roamSpan;
              c.roamCd = 3 + Math.random() * 5;
            }
          }
        } else {
          const dx = home - c.x;
          if (Math.abs(dx) > 1) {
            c.x += Math.sign(dx) * Math.min(Math.abs(dx), 40 * dt);
          }
          c.facing = home < this.width * 0.5 ? 1 : -1;
        }
        c.x = Math.max(24, Math.min(this.width - 24, c.x));
      }

      // 4. Particles
      for (const p of this.particles) {
        p.life += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 32 * dt;
      }
      this.particles = this.particles.filter((p) => p.life < p.maxLife);
    }

    // -----------------------------------------------------------------------
    // Curated Atmospheric Backdrops (Studio / Desk / Sakura / Night)
    // -----------------------------------------------------------------------
    #renderBackdrop(ctx) {
      const w = this.width;
      const h = this.height;
      const fy = this.floorY();

      if (this.scene === 'minimal') {
        // Codex Studio: seamless IDE-integrated neutral stage with soft radial light
        ctx.fillStyle = this.hostBg || (this.isDark ? '#121214' : '#fafafa');
        ctx.fillRect(0, 0, w, h);

        // Soft studio spotlight behind pet
        const glow = ctx.createRadialGradient(w * 0.5, fy - 42, 8, w * 0.5, fy - 24, Math.max(w * 0.52, 160));
        if (this.isDark) {
          glow.addColorStop(0, 'rgba(255, 255, 255, 0.045)');
          glow.addColorStop(0.6, 'rgba(255, 255, 255, 0.014)');
          glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
        } else {
          glow.addColorStop(0, 'rgba(0, 0, 0, 0.032)');
          glow.addColorStop(0.6, 'rgba(0, 0, 0, 0.01)');
          glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
        }
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, w, h);

        // Subtle architectural surface floor
        const floorGrad = ctx.createLinearGradient(0, fy, 0, h);
        if (this.isDark) {
          floorGrad.addColorStop(0, 'rgba(255, 255, 255, 0.03)');
          floorGrad.addColorStop(1, 'rgba(0, 0, 0, 0.16)');
        } else {
          floorGrad.addColorStop(0, 'rgba(0, 0, 0, 0.025)');
          floorGrad.addColorStop(1, 'rgba(0, 0, 0, 0.05)');
        }
        ctx.fillStyle = floorGrad;
        ctx.fillRect(0, fy, w, h - fy);

        // Delicate fading hairline horizon
        const lineGrad = ctx.createLinearGradient(0, 0, w, 0);
        const lineCol = this.isDark ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.075)';
        lineGrad.addColorStop(0, 'transparent');
        lineGrad.addColorStop(0.15, lineCol);
        lineGrad.addColorStop(0.85, lineCol);
        lineGrad.addColorStop(1, 'transparent');
        ctx.fillStyle = lineGrad;
        ctx.fillRect(0, fy, w, 1);

        // Quiet floating ambient motes
        for (const a of this.ambient.slice(0, 10)) {
          const driftY = ((a.y * (fy - 24) - this.timeSec * 5 * a.s) % Math.max(40, fy - 24) + (fy - 24)) % Math.max(40, fy - 24);
          const alpha = 0.06 + 0.08 * Math.abs(Math.sin(this.timeSec * 0.8 + a.phase));
          ctx.fillStyle = this.isDark ? `rgba(255,255,255,${alpha.toFixed(3)})` : `rgba(0,0,0,${(alpha * 0.65).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(a.x * w, driftY + 10, a.s * 0.9, 0, Math.PI * 2);
          ctx.fill();
        }
        return;
      }

      if (this.scene === 'night') {
        const sky = ctx.createLinearGradient(0, 0, 0, fy);
        sky.addColorStop(0, '#0a0c13');
        sky.addColorStop(0.65, '#121524');
        sky.addColorStop(1, '#1a1d32');
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, w, fy);

        // Twinkling multi-scale stars
        for (const a of this.ambient) {
          const alpha = 0.16 + 0.68 * Math.pow(Math.abs(Math.sin(this.timeSec * 1.15 + a.phase)), 1.6);
          ctx.fillStyle = `rgba(235, 240, 255, ${alpha.toFixed(2)})`;
          const r = a.s > 1.5 ? 1.3 : 0.85;
          ctx.beginPath();
          ctx.arc(a.x * w, a.y * (fy - 28) + 8, r, 0, Math.PI * 2);
          ctx.fill();
        }

        // Soft glowing lunar halo + refined crescent moon
        const mx = w - 46;
        const my = 36;
        const halo = ctx.createRadialGradient(mx, my, 6, mx, my, 44);
        halo.addColorStop(0, 'rgba(254, 243, 199, 0.24)');
        halo.addColorStop(0.5, 'rgba(199, 210, 254, 0.07)');
        halo.addColorStop(1, 'rgba(199, 210, 254, 0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(mx, my, 44, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#fef3c7';
        ctx.beginPath();
        ctx.arc(mx, my, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0f1220';
        ctx.beginPath();
        ctx.arc(mx + 5.5, my - 3.5, 10.5, 0, Math.PI * 2);
        ctx.fill();

        // Occasional subtle shooting star
        const meteorPhase = (this.timeSec * 0.18) % 1;
        if (meteorPhase < 0.14) {
          const p = meteorPhase / 0.14;
          const sx = w * 0.2 + p * w * 0.32;
          const sy = 18 + p * 34;
          const mg = ctx.createLinearGradient(sx, sy, sx - 28, sy - 10);
          mg.addColorStop(0, `rgba(255,255,255,${((1 - p) * 0.65).toFixed(2)})`);
          mg.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.strokeStyle = mg;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx - 28, sy - 10);
          ctx.stroke();
        }

        // Quiet distant horizon skyline silhouette
        ctx.fillStyle = 'rgba(10, 12, 22, 0.55)';
        ctx.fillRect(14, fy - 18, 22, 18);
        ctx.fillRect(40, fy - 28, 18, 28);
        ctx.fillRect(62, fy - 14, 26, 14);
        ctx.fillRect(w - 64, fy - 22, 24, 22);
        ctx.fillRect(w - 36, fy - 15, 20, 15);

        // Stone terrace floor with faint lunar rim
        const terrace = ctx.createLinearGradient(0, fy, 0, h);
        terrace.addColorStop(0, '#181c2b');
        terrace.addColorStop(1, '#10131e');
        ctx.fillStyle = terrace;
        ctx.fillRect(0, fy, w, h - fy);
        ctx.fillStyle = 'rgba(226, 232, 240, 0.14)';
        ctx.fillRect(0, fy, w, 1);
        return;
      }

      if (this.scene === 'garden') {
        const sky = ctx.createLinearGradient(0, 0, 0, fy);
        if (this.isDark) {
          sky.addColorStop(0, '#161420');
          sky.addColorStop(0.65, '#221b2c');
          sky.addColorStop(1, '#2d2133');
        } else {
          sky.addColorStop(0, '#f3f6fc');
          sky.addColorStop(0.6, '#fbf3f7');
          sky.addColorStop(1, '#fce7f0');
        }
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, w, fy);

        // Soft distant hill silhouette
        ctx.fillStyle = this.isDark ? 'rgba(244, 114, 182, 0.06)' : 'rgba(244, 114, 182, 0.11)';
        ctx.beginPath();
        ctx.moveTo(0, fy);
        ctx.quadraticCurveTo(w * 0.28, fy - 34, w * 0.62, fy - 14);
        ctx.quadraticCurveTo(w * 0.85, fy - 4, w, fy - 24);
        ctx.lineTo(w, fy);
        ctx.closePath();
        ctx.fill();

        // Gracefully tumbling oval sakura petals
        for (const a of this.ambient.slice(0, 14)) {
          const px = ((a.x * w + this.timeSec * 13 * a.s + Math.sin(this.timeSec * 1.4 + a.phase) * 8) % (w + 24)) - 12;
          const py = ((a.y * fy + this.timeSec * 10 * a.s) % Math.max(40, fy));
          const rot = a.tilt + this.timeSec * (0.9 + a.s * 0.4);
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(rot);
          ctx.fillStyle = this.isDark ? 'rgba(249, 168, 212, 0.42)' : 'rgba(244, 114, 182, 0.56)';
          ctx.beginPath();
          ctx.ellipse(0, 0, 3.2 * a.s * 0.75, 1.7 * a.s * 0.75, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Layered meadow floor
        const grass = ctx.createLinearGradient(0, fy, 0, h);
        if (this.isDark) {
          grass.addColorStop(0, '#162922');
          grass.addColorStop(1, '#101e19');
        } else {
          grass.addColorStop(0, '#dcfce7');
          grass.addColorStop(1, '#bbf7d0');
        }
        ctx.fillStyle = grass;
        ctx.fillRect(0, fy, w, h - fy);
        ctx.fillStyle = this.isDark ? 'rgba(52, 211, 153, 0.25)' : 'rgba(16, 185, 129, 0.35)';
        ctx.fillRect(0, fy, w, 1.5);
        return;
      }

      // Cozy Minimalist Studio Desk ('desk')
      const wall = ctx.createLinearGradient(0, 0, 0, fy);
      if (this.isDark) {
        wall.addColorStop(0, '#141519');
        wall.addColorStop(1, '#1b1d23');
      } else {
        wall.addColorStop(0, '#f7f6f2');
        wall.addColorStop(1, '#edeae2');
      }
      ctx.fillStyle = wall;
      ctx.fillRect(0, 0, w, fy);

      // Subtle architectural window + soft angled sunlight / moonlight shaft
      if (h >= 170) {
        const winW = 78;
        const winH = 56;
        const wx = w - winW - 20;
        const wy = 18;

        // Angled light beam across wall
        const beam = ctx.createLinearGradient(wx + winW, wy, wx - 90, fy);
        if (this.isDark) {
          beam.addColorStop(0, 'rgba(186, 210, 255, 0.075)');
          beam.addColorStop(1, 'rgba(186, 210, 255, 0)');
        } else {
          beam.addColorStop(0, 'rgba(255, 248, 225, 0.55)');
          beam.addColorStop(1, 'rgba(255, 248, 225, 0)');
        }
        ctx.fillStyle = beam;
        ctx.beginPath();
        ctx.moveTo(wx, wy + winH);
        ctx.lineTo(wx + winW, wy);
        ctx.lineTo(wx + winW - 44, fy);
        ctx.lineTo(wx - 76, fy);
        ctx.closePath();
        ctx.fill();

        // Recessed window pane
        const winGrad = ctx.createLinearGradient(wx, wy, wx, wy + winH);
        if (this.isDark) {
          winGrad.addColorStop(0, '#0f1320');
          winGrad.addColorStop(1, '#1a2238');
        } else {
          winGrad.addColorStop(0, '#dbeafe');
          winGrad.addColorStop(1, '#f0f7ff');
        }
        ctx.fillStyle = winGrad;
        ctx.beginPath();
        ctx.roundRect(wx, wy, winW, winH, 4);
        ctx.fill();

        if (this.isDark) {
          ctx.fillStyle = 'rgba(254, 243, 199, 0.85)';
          ctx.beginPath();
          ctx.arc(wx + 54, wy + 18, 5, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
          const drift = Math.sin(this.timeSec * 0.35) * 4;
          ctx.beginPath();
          ctx.roundRect(wx + 12 + drift, wy + 15, 26, 7, 3.5);
          ctx.roundRect(wx + 38 - drift * 0.7, wy + 31, 22, 6, 3);
          ctx.fill();
        }

        // Hairline mullion & frame
        ctx.strokeStyle = this.isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(15, 23, 42, 0.12)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(wx, wy, winW, winH, 4);
        ctx.moveTo(wx + winW / 2, wy);
        ctx.lineTo(wx + winW / 2, wy + winH);
        ctx.moveTo(wx, wy + winH / 2);
        ctx.lineTo(wx + winW, wy + winH / 2);
        ctx.stroke();
      }

      // Warm walnut / natural oak desk surface
      const wood = ctx.createLinearGradient(0, fy, 0, h);
      if (this.isDark) {
        wood.addColorStop(0, '#231f1d');
        wood.addColorStop(1, '#171413');
      } else {
        wood.addColorStop(0, '#ece3d5');
        wood.addColorStop(1, '#dfd2be');
      }
      ctx.fillStyle = wood;
      ctx.fillRect(0, fy, w, h - fy);

      // Specular bevel line along desk top
      ctx.fillStyle = this.isDark ? 'rgba(255, 238, 215, 0.11)' : 'rgba(255, 255, 255, 0.72)';
      ctx.fillRect(0, fy, w, 1.5);
      ctx.fillStyle = this.isDark ? 'rgba(0, 0, 0, 0.35)' : 'rgba(120, 90, 50, 0.12)';
      ctx.fillRect(0, fy + 1.5, w, 1);
    }

    // -----------------------------------------------------------------------
    // Soft Radial Contact Shadow
    // -----------------------------------------------------------------------
    #drawShadow(ctx, x, y, rx, alphaScale = 1) {
      ctx.save();
      const ry = Math.max(4, rx * 0.24);
      ctx.translate(x, y + 2);
      ctx.scale(1, ry / rx);
      const grad = ctx.createRadialGradient(0, 0, rx * 0.08, 0, 0, rx);
      const peak = (this.isDark ? 0.36 : 0.16) * alphaScale;
      grad.addColorStop(0, `rgba(0, 0, 0, ${peak.toFixed(3)})`);
      grad.addColorStop(0.55, `rgba(0, 0, 0, ${(peak * 0.42).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // -----------------------------------------------------------------------
    // Codex-Style Animated Speech Bubble with Pointer Tail
    // -----------------------------------------------------------------------
    #drawBubble(ctx, x, y, text) {
      if (!text) return;
      if (this.main.lastBubbleKey !== text) {
        this.main.lastBubbleKey = text;
        this.main.bubbleStartSec = this.timeSec;
      }
      const age = Math.max(0, this.timeSec - this.main.bubbleStartSec);
      const enter = Math.min(1, age / 0.18);
      const ease = 1 - Math.pow(1 - enter, 3);
      const scale = 0.92 + 0.08 * ease;
      const liftY = (1 - ease) * 4;

      ctx.save();
      ctx.font = '500 11.5px -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif';
      const clipped = text.length > 34 ? text.slice(0, 33) + '…' : text;
      const tw = ctx.measureText(clipped).width;
      const padX = 10;
      const bw = Math.min(this.width - 18, tw + padX * 2);
      const bh = 25;
      const bx = Math.max(9, Math.min(this.width - bw - 9, x - bw / 2));
      const by = Math.max(9, y - bh - 12);
      const tailX = Math.max(bx + 12, Math.min(bx + bw - 12, x));

      const cx = bx + bw / 2;
      const cy = by + bh / 2;
      ctx.globalAlpha = ease;
      ctx.translate(cx, cy + liftY);
      ctx.scale(scale, scale);
      ctx.translate(-cx, -cy);

      // Soft macOS drop shadow
      ctx.shadowColor = this.isDark ? 'rgba(0, 0, 0, 0.36)' : 'rgba(0, 0, 0, 0.12)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 4;

      ctx.fillStyle = this.isDark ? 'rgba(24, 24, 27, 0.92)' : 'rgba(255, 255, 255, 0.96)';
      ctx.strokeStyle = this.isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.09)';
      ctx.lineWidth = 1;

      // Pill body + smooth triangular pointer tail
      const r = 10;
      ctx.beginPath();
      ctx.moveTo(bx + r, by);
      ctx.lineTo(bx + bw - r, by);
      ctx.quadraticCurveTo(bx + bw, by, bx + bw, by + r);
      ctx.lineTo(bx + bw, by + bh - r);
      ctx.quadraticCurveTo(bx + bw, by + bh, bx + bw - r, by + bh);
      ctx.lineTo(tailX + 4.5, by + bh);
      ctx.lineTo(tailX, by + bh + 4.5);
      ctx.lineTo(tailX - 4.5, by + bh);
      ctx.lineTo(bx + r, by + bh);
      ctx.quadraticCurveTo(bx, by + bh, bx, by + bh - r);
      ctx.lineTo(bx, by + r);
      ctx.quadraticCurveTo(bx, by, bx + r, by);
      ctx.closePath();
      ctx.fill();

      ctx.shadowColor = 'transparent';
      ctx.stroke();

      ctx.fillStyle = this.isDark ? '#f4f4f6' : '#17171a';
      ctx.textBaseline = 'middle';
      ctx.fillText(clipped, bx + padX, by + bh / 2 + 0.5);
      ctx.restore();
    }

    // -----------------------------------------------------------------------
    // Subagent / Swarm Companion Actor + Refined Floating Glass Nameplate
    // -----------------------------------------------------------------------
    #renderCompanion(ctx, c) {
      const cy = this.floorY() + (c.yOff ?? -16);
      const scaleMul = Math.max(0.74, Math.min(1.28, 0.85 + ((this.petScale || 1.0) - 1.0) * 0.48));
      const scale = (c.scale ?? 0.56) * scaleMul;
      const petMeta = this.petsById.get(c.petId);
      const species = petMeta?.species || 'bot';
      const isHover = this.hoveredCompanion === c;
      const moveState = c.mood === 'idle' && c.targetX !== null
        ? (c.facing >= 0 ? 'walk-right' : 'walk-left')
        : c.mood;

      // Subtle luminous ground ring on hover
      if (isHover) {
        ctx.save();
        ctx.strokeStyle = this.isDark ? 'rgba(255, 255, 255, 0.35)' : 'rgba(23, 23, 26, 0.25)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.ellipse(c.x, cy + 2, Math.round(28 * scale), Math.max(5, Math.round(7 * scale)), 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      this.#drawShadow(ctx, c.x, cy, Math.round(26 * scale));
      drawProceduralPet(ctx, {
        species,
        x: c.x,
        y: cy,
        scale,
        state: moveState,
        facing: c.facing,
        timeSec: this.timeSec + c.x * 0.01,
      });

      // Refined macOS micro-pill nameplate
      ctx.save();
      const compact = this.width < 355 || this.overlayMode;
      ctx.font = compact
        ? '500 9.5px -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif'
        : '500 10.5px -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif';
      const maxLen = compact ? 10 : 12;
      const label = c.role.length > maxLen ? c.role.slice(0, maxLen - 1) + '…' : c.role;
      const lw = ctx.measureText(label).width;
      const pw = lw + (compact ? 16 : 19);
      const ph = compact ? 16 : 18;
      const px = Math.max(4, Math.min(this.width - pw - 4, c.x - pw / 2));
      const py = cy + 8;
      c._pillW = pw;

      ctx.shadowColor = this.isDark ? 'rgba(0, 0, 0, 0.32)' : 'rgba(0, 0, 0, 0.10)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 2;

      if (isHover) {
        ctx.fillStyle = this.isDark ? '#f4f4f6' : '#17171a';
        ctx.strokeStyle = 'transparent';
      } else {
        ctx.fillStyle = this.isDark ? 'rgba(22, 22, 25, 0.84)' : 'rgba(255, 255, 255, 0.90)';
        ctx.strokeStyle = this.isDark ? 'rgba(255, 255, 255, 0.11)' : 'rgba(0, 0, 0, 0.085)';
      }
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(px, py, pw, ph, 999);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      if (!isHover) ctx.stroke();

      // Status dot
      ctx.fillStyle = MOOD_DOT_COLORS[c.mood] || '#71717a';
      ctx.beginPath();
      ctx.arc(px + (compact ? 6.5 : 8), py + ph / 2, compact ? 2.4 : 2.7, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = isHover
        ? (this.isDark ? '#111113' : '#ffffff')
        : (this.isDark ? '#f4f4f6' : '#17171a');
      ctx.textBaseline = 'middle';
      ctx.fillText(label, px + (compact ? 11.5 : 14), py + ph / 2 + 0.5);
      ctx.restore();
    }

    #renderMainPet(ctx) {
      const fy = this.mainFootY();
      const baseMood = this.effectiveMainMood();
      const animState = Math.abs(this.main.vx) > 6
        ? (this.main.vx > 0 ? 'walk-right' : 'walk-left')
        : baseMood;

      const petMeta = this.petsById.get(this.main.petId);
      const scale = this.mainScale();
      const shadowRx = petMeta?.kind === 'spritesheet' ? Math.round(46 * scale) : Math.round(26 * scale);
      this.#drawShadow(ctx, this.main.x, fy, Math.max(20, shadowRx));

      let topY = fy - 76;

      if (petMeta?.kind === 'spritesheet') {
        const sheet = this.spriteCache.get(petMeta.id);
        let gazeAngle = null;
        const gazeFresh = (this.timeSec - this.pointer.lastMoveSec) < (this.pointer.inside ? 1.8 : 1.35);
        if (animState === 'idle' && gazeFresh && (this.pointer.inside || this.pointer.globalActive)) {
          const anchorX = this.main.x;
          const anchorY = fy - 208 * scale * (1 - (petMeta.gazeAnchor?.y ?? 0.3));
          const dx = this.pointer.x - anchorX;
          const dy = this.pointer.y - anchorY;
          if (Math.hypot(dx, dy) > 22) {
            // Soften downward pitch so typing in a bottom chat input maps to a friendly side-glance
            // instead of bowing the head straight down; reserve straight-down gaze for close near-feet hover.
            const closeBeneathFeet = Math.abs(dx) <= 48 && dy > 22 && dy <= 150;
            const effDy = dy > 0 && !closeBeneathFeet ? dy * 0.42 : dy;
            const fromTop = (((Math.atan2(effDy, dx) + Math.PI / 2) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
            const sector = (Math.PI * 2) / 16;
            const prevIdx = this.pointer.lastGazeIdx;
            let chosenIdx;
            if (prevIdx >= 0) {
              const prevCenter = prevIdx * sector;
              let diff = Math.abs(fromTop - prevCenter);
              if (diff > Math.PI) diff = Math.PI * 2 - diff;
              chosenIdx = diff < sector * 0.64 ? prevIdx : (Math.round(fromTop / sector) % 16);
            } else {
              chosenIdx = Math.round(fromTop / sector) % 16;
            }
            // Clamp strong head-bowed sectors (7=SSE, 8=S, 9=SSW) unless cursor is directly under feet
            if (!closeBeneathFeet && (chosenIdx === 7 || chosenIdx === 8 || chosenIdx === 9)) {
              if (chosenIdx === 8) {
                chosenIdx = -1; // return to upright front-facing idle breathing
              } else {
                chosenIdx = chosenIdx === 7 ? 6 : 10;
              }
            }
            this.pointer.lastGazeIdx = chosenIdx;
            if (chosenIdx >= 0) {
              gazeAngle = chosenIdx * sector - Math.PI / 2;
            }
          }
        } else if (!gazeFresh) {
          this.pointer.lastGazeIdx = -1;
        }
        const drawn = sheet?.draw(ctx, {
          x: this.main.x,
          y: fy,
          scale,
          state: animState,
          timeSec: this.timeSec,
          gazeAngle,
        });
        const topTrim = sheet?.contentTopFrac ?? 0.13;
        topY = fy - 208 * scale * (1 - topTrim);
        if (!drawn) {
          drawProceduralPet(ctx, {
            species: 'cat',
            x: this.main.x,
            y: fy,
            scale: 1,
            state: animState,
            facing: this.main.facing,
            timeSec: this.timeSec,
          });
        }
      } else {
        drawProceduralPet(ctx, {
          species: petMeta?.species || 'cat',
          x: this.main.x,
          y: fy,
          scale,
          state: animState,
          facing: this.main.facing,
          timeSec: this.timeSec,
        });
        topY = fy - 68 * scale;
      }

      // Speech bubble (skip redundant live activity bubble when Codex banner is visible above pet)
      let bubble = '';
      if (this.main.bubbleText && this.timeSec < this.main.bubbleUntil) {
        bubble = this.main.bubbleText;
      } else if (!this.suppressActivityBubble && this.main.activity && baseMood !== 'idle') {
        bubble = this.main.activity;
      }
      if (bubble) {
        this.#drawBubble(ctx, this.main.x, topY, bubble);
      } else {
        this.main.lastBubbleKey = '';
      }
    }

    #render() {
      const ctx = this.ctx;
      ctx.save();
      ctx.scale(this.dpr, this.dpr);

      if (this.overlayMode) {
        ctx.clearRect(0, 0, this.width, this.height);
      } else {
        this.#renderBackdrop(ctx);
      }

      // Render subagent / swarm companion pets in depth-sorted background row
      const visComps = [...this.#visibleCompanions()].sort((a, b) => (a.yOff ?? 8) - (b.yOff ?? 8));
      for (const c of visComps) {
        this.#renderCompanion(ctx, c);
      }

      // Render bouncing treats with dynamic ground shadows
      const fy = this.mainFootY();
      ctx.font = '17px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const tr of this.treats) {
        const heightAboveFloor = Math.max(0, (fy - 6) - tr.y);
        const shadowScale = Math.max(0.35, 1 - heightAboveFloor / 180);
        this.#drawShadow(ctx, tr.x, fy, 11 * shadowScale, shadowScale * 0.85);
        ctx.fillText(tr.icon, tr.x, tr.y);
      }
      ctx.textAlign = 'left';

      // Render main pet in foreground
      this.#renderMainPet(ctx);

      // Render delicate vector sparkles & translucent hearts along outer halo
      ctx.save();
      for (const p of this.particles) {
        const prog = p.life / p.maxLife;
        const alpha = Math.max(0, (1 - prog * prog) * 0.72);
        ctx.globalAlpha = alpha;
        if (p.kind === 'heart') {
          ctx.font = '600 11px -apple-system, BlinkMacSystemFont, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#f472b6';
          ctx.fillText('♡', p.x, p.y);
        } else {
          const r = (p.size || 3.8) * (1 - prog * 0.3);
          ctx.fillStyle = this.isDark ? '#fde68a' : '#f59e0b';
          ctx.beginPath();
          ctx.moveTo(p.x, p.y - r);
          ctx.quadraticCurveTo(p.x, p.y, p.x + r, p.y);
          ctx.quadraticCurveTo(p.x, p.y, p.x, p.y + r);
          ctx.quadraticCurveTo(p.x, p.y, p.x - r, p.y);
          ctx.quadraticCurveTo(p.x, p.y, p.x, p.y - r);
          ctx.fill();
        }
      }
      ctx.restore();

      ctx.restore();
    }
  }

  scope.PetTerrarium = PetTerrarium;
})(typeof globalThis !== 'undefined' ? globalThis : window);
