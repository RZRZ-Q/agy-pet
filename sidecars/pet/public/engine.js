/**
 * Interactive Pixel Terrarium & Multi-Agent Swarm Engine.
 *
 * Manages:
 * - Main pet roaming, mouse gaze tracking, mood animations, speech bubbles
 * - Subagent / Swarm companion pets (each with nameplate, live mood dot, click-to-open chat!)
 * - Bouncing physics treats (coffee, onigiri, cookie, ramen) that the pet chases & eats
 * - Heart / star / petal / firefly particles + 3 theme-aware pixel backdrops (desk / garden / night)
 */
(function (scope) {
  const { CodexSpriteSheet, drawProceduralPet } = scope.PetSprites;

  const TREAT_ICONS = ['🍙', '☕', '🍪', '🍜', '🍓', '🧁'];

  const MOOD_DOT_COLORS = {
    working: '#22c55e',
    review: '#38bdf8',
    waiting: '#f59e0b',
    jumping: '#a855f7',
    waving: '#ec4899',
    failed: '#ef4444',
    sleeping: '#94a3b8',
    idle: '#64748b',
  };

  class PetTerrarium {
    constructor(canvas, { onPatMain, onEatTreat, onClickCompanion, onOverlayPointerDown } = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.onPatMain = onPatMain;
      this.onEatTreat = onEatTreat;
      this.onClickCompanion = onClickCompanion;
      this.onOverlayPointerDown = onOverlayPointerDown;
      this.dragMoved = false;

      this.width = 320;
      this.height = 240;
      this.dpr = window.devicePixelRatio || 1;
      this.isDark = true;
      this.scene = 'desk';
      this.overlayMode = false;
      this.overlaySize = 'medium';

      this.spriteCache = new Map(); // petId -> CodexSpriteSheet
      this.petsById = new Map();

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
        activity: '',
      };

      // Subagent / Swarm companion actors
      this.companions = []; // [{ conversationId, role, petId, mood, activity, x, targetX, facing, roamCd }]
      this.hoveredCompanion = null;

      // Interactive entities
      this.treats = [];    // [{ x, y, vx, vy, icon, eaten }]
      this.particles = []; // [{ x, y, vx, vy, text, color, life, maxLife }]
      this.ambient = [];   // petals / stars / fireflies

      this.pointer = { x: 0, y: 0, inside: false, globalActive: false };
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
      for (let i = 0; i < 24; i++) {
        this.ambient.push({
          x: Math.random(),
          y: Math.random(),
          s: 0.5 + Math.random() * 1.4,
          phase: Math.random() * Math.PI * 2,
          speed: 0.02 + Math.random() * 0.04,
        });
      }
    }

    #bindEvents() {
      this.canvas.addEventListener('pointermove', (e) => {
        const r = this.canvas.getBoundingClientRect();
        this.pointer.x = e.clientX - r.left;
        this.pointer.y = e.clientY - r.top;
        this.pointer.inside = true;
        this.hoveredCompanion = this.#hitTestCompanion(this.pointer.x, this.pointer.y);
        const hitMain = this.#hitTestMain(this.pointer.x, this.pointer.y);
        this.canvas.style.cursor = this.hoveredCompanion || hitMain ? 'pointer' : 'default';
      });

      this.canvas.addEventListener('pointerleave', () => {
        this.pointer.inside = false;
        this.hoveredCompanion = null;
        this.canvas.style.cursor = 'default';
      });

      this.canvas.addEventListener('pointerdown', (e) => {
        if (e.button === 0 && this.overlayMode) {
          this.dragMoved = false;
          this.onOverlayPointerDown?.(e);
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

        // 1. Check companion click FIRST -> jump to subagent conversation!
        const sub = this.#hitTestCompanion(cx, cy);
        if (sub) {
          this.spawnParticles(sub.x, this.floorY() - 32, '💬', 3);
          this.onClickCompanion?.(sub);
          return;
        }

        // 2. Check main pet click -> pat!
        if (this.#hitTestMain(cx, cy)) {
          this.triggerPat();
          this.onPatMain?.();
          return;
        }

        // 3. Clicking empty floor nudges pet to walk over there!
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
      if (this.overlayMode) return Math.round(this.height * 0.88);
      return Math.round(this.height * 0.80);
    }

    mainScale() {
      const pet = this.petsById.get(this.main.petId);
      if (this.overlayMode) {
        if (pet?.kind === 'spritesheet') {
          const map = { small: 112, medium: 146, large: 186 };
          const desired = map[this.overlaySize] || 146;
          const targetH = Math.min(desired, this.height * 0.74);
          return targetH / 208;
        }
        const pMap = { small: 0.92, medium: 1.24, large: 1.54 };
        return pMap[this.overlaySize] || 1.24;
      }
      const compact = this.height < 210 || this.width < 260;
      if (pet?.kind === 'spritesheet') {
        const targetH = compact ? Math.min(92, this.height * 0.56) : Math.min(138, this.height * 0.52);
        return targetH / 208;
      }
      return compact ? 0.82 : Math.min(1.25, Math.max(0.85, this.height / 245));
    }

    setOverlayMode(on, size = 'medium') {
      this.overlayMode = Boolean(on);
      if (size) this.overlaySize = size;
      this.main.x = this.width * 0.5;
      this.resize();
    }

    setOverlaySize(size) {
      if (['small', 'medium', 'large'].includes(size)) {
        this.overlaySize = size;
      }
    }

    setGlobalPointer(localX, localY) {
      this.pointer.x = localX;
      this.pointer.y = localY;
      this.pointer.globalActive = true;
    }

    getMainHitbox() {
      const fy = this.floorY() + 6;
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

    #companionSlotLayout(index, total) {
      // Depth-layered flanking wing slots so companions never overlap the centered main pet!
      const compact = this.width < 310;
      const slots = compact
        ? [
            { xFrac: 0.16, yOff: -14 },
            { xFrac: 0.84, yOff: -14 },
          ]
        : [
            { xFrac: 0.13, yOff: -16 },
            { xFrac: 0.87, yOff: -16 },
            { xFrac: 0.27, yOff: -28 },
            { xFrac: 0.73, yOff: -28 },
          ];
      const s = slots[index % slots.length];
      return {
        homeX: Math.max(28, Math.min(this.width - 28, this.width * s.xFrac)),
        yOff: s.yOff,
        scale: compact ? 0.48 : (index >= 2 ? 0.52 : 0.58),
      };
    }

    #visibleCompanions() {
      const cap = this.width < 310 ? 2 : 4;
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
      this.main.y = this.floorY() + 6;
      // Re-anchor companion home slots cleanly on resize
      for (let i = 0; i < this.companions.length; i++) {
        const layout = this.#companionSlotLayout(i, this.companions.length);
        this.companions[i].homeX = layout.homeX;
        this.companions[i].yOff = layout.yOff;
        this.companions[i].scale = layout.scale;
        this.companions[i].x = layout.homeX;
      }
    }

    setTheme(isDark) {
      this.isDark = Boolean(isDark);
    }

    setScene(scene) {
      this.scene = scene || 'desk';
    }

    setPetsCatalog(pets, tokenUrlFn) {
      this.petsById.clear();
      for (const p of pets || []) {
        this.petsById.set(p.id, p);
        if (p.kind === 'spritesheet' && !this.spriteCache.has(p.id)) {
          this.spriteCache.set(p.id, new CodexSpriteSheet(p, tokenUrlFn(p.sheetUrl)));
        }
      }
    }

    setActivePet(petId) {
      if (this.main.petId !== petId) {
        this.main.petId = petId;
        this.triggerTransient('waving', 2.4, scope.PetI18n?.pick('bubblePat') || 'Hi! ✨');
        this.spawnParticles(this.main.x, this.floorY() - 50, '✨', 6);
      }
    }

    setLiveMood(mood, activity = '') {
      const prev = this.main.liveMood;
      this.main.liveMood = mood || 'idle';
      this.main.activity = activity || '';
      if (mood !== prev && mood === 'jumping') {
        this.spawnParticles(this.main.x, this.floorY() - 60, '🎉', 5);
      } else if (mood !== prev && mood === 'waving') {
        this.spawnParticles(this.main.x, this.floorY() - 56, '✨', 4);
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
        const layout = this.#companionSlotLayout(i, n);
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
          this.spawnParticles(layout.homeX, this.floorY() + layout.yOff - 32, '✨', 4);
        }
      }
      this.companions = next;
    }

    triggerTransient(mood, durationSec, bubbleText = '') {
      this.main.transientMood = mood;
      this.main.transientUntil = this.timeSec + durationSec;
      if (bubbleText) {
        this.main.bubbleText = bubbleText;
        this.main.bubbleUntil = this.timeSec + Math.max(2.4, durationSec);
      }
    }

    triggerPat() {
      const msg = scope.PetI18n?.pick('bubblePat') || 'Hehe! ♡';
      this.triggerTransient('waving', 2.2, msg);
      this.spawnParticles(this.main.x, this.floorY() - 64, '❤️', 5);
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

    spawnParticles(x, y, text, count = 4) {
      for (let i = 0; i < count; i++) {
        this.particles.push({
          x: x + (Math.random() - 0.5) * 28,
          y: y + (Math.random() - 0.5) * 14,
          vx: (Math.random() - 0.5) * 38,
          vy: -32 - Math.random() * 36,
          text,
          life: 0,
          maxLife: 1.1 + Math.random() * 0.5,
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
      const fy = this.floorY();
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

      // 2. Main pet movement: chase treat OR roam peacefully when idle
      const activeTreat = this.treats.find((tr) => !tr.eaten);
      const baseMood = this.effectiveMainMood();

      if (activeTreat && !this.main.overrideMood) {
        const dx = activeTreat.x - this.main.x;
        if (Math.abs(dx) < 22 && Math.abs(activeTreat.y - (fy - 6)) < 36) {
          activeTreat.eaten = true;
          const msg = scope.PetI18n?.pick('bubbleFeed') || 'Yum!!';
          this.triggerTransient('jumping', 2.2, msg);
          this.spawnParticles(activeTreat.x, fy - 42, '💖', 5);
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
          // Stay perched cleanly at center of floating overlay window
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

      // 3. Companion subagent pets gentle roaming strictly within their wing slot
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
          // Gently settle back onto home wing slot when actively working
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
        p.vy += 40 * dt;
      }
      this.particles = this.particles.filter((p) => p.life < p.maxLife);
    }

    #renderBackdrop(ctx) {
      const w = this.width;
      const h = this.height;
      const fy = this.floorY();

      if (this.scene === 'night') {
        const sky = ctx.createLinearGradient(0, 0, 0, fy);
        sky.addColorStop(0, '#0b1120');
        sky.addColorStop(1, '#1e1b4b');
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, w, fy);

        // Twinkling pixel stars
        for (const a of this.ambient) {
          const alpha = 0.25 + 0.65 * Math.abs(Math.sin(this.timeSec * 1.4 + a.phase));
          ctx.fillStyle = `rgba(226, 232, 240, ${alpha.toFixed(2)})`;
          ctx.fillRect(Math.round(a.x * w), Math.round(a.y * (fy - 18)), Math.ceil(a.s * 1.6), Math.ceil(a.s * 1.6));
        }

        // Crescent moon
        ctx.fillStyle = '#fde68a';
        ctx.beginPath();
        ctx.arc(w - 42, 34, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#111834';
        ctx.beginPath();
        ctx.arc(w - 36, 30, 12, 0, Math.PI * 2);
        ctx.fill();

        // Terrace floor
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(0, fy, w, h - fy);
        ctx.fillStyle = '#334155';
        ctx.fillRect(0, fy, w, 3);
      } else if (this.scene === 'garden') {
        const sky = ctx.createLinearGradient(0, 0, 0, fy);
        if (this.isDark) {
          sky.addColorStop(0, '#1c192b');
          sky.addColorStop(1, '#2f2238');
        } else {
          sky.addColorStop(0, '#eff6ff');
          sky.addColorStop(1, '#fdf2f8');
        }
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, w, fy);

        // Drifting sakura petals
        ctx.fillStyle = this.isDark ? 'rgba(244, 114, 182, 0.55)' : 'rgba(244, 114, 182, 0.75)';
        for (const a of this.ambient.slice(0, 14)) {
          const px = ((a.x * w + this.timeSec * 16 * a.s) % (w + 20)) - 10;
          const py = ((a.y * fy + this.timeSec * 12 * a.s) % Math.max(40, fy));
          ctx.fillRect(Math.round(px), Math.round(py), 4, 3);
        }

        // Soft meadow floor
        ctx.fillStyle = this.isDark ? '#143326' : '#d1fae5';
        ctx.fillRect(0, fy, w, h - fy);
        ctx.fillStyle = this.isDark ? '#10b981' : '#34d399';
        ctx.fillRect(0, fy, w, 3);
      } else {
        // Cozy Pixel Desk (theme-aware!)
        const wall = ctx.createLinearGradient(0, 0, 0, fy);
        if (this.isDark) {
          wall.addColorStop(0, '#161822');
          wall.addColorStop(1, '#1e2230');
        } else {
          wall.addColorStop(0, '#f8fafc');
          wall.addColorStop(1, '#eef2f7');
        }
        ctx.fillStyle = wall;
        ctx.fillRect(0, 0, w, fy);

        // Subtle pixel window on upper right (only if pane tall enough)
        if (h >= 180) {
          const winW = 74;
          const winH = 54;
          const wx = w - winW - 18;
          const wy = 16;
          ctx.fillStyle = this.isDark ? '#0f172a' : '#dbeafe';
          ctx.fillRect(wx, wy, winW, winH);
          if (this.isDark) {
            ctx.fillStyle = '#fde68a';
            ctx.fillRect(wx + 50, wy + 12, 8, 8);
            ctx.fillStyle = 'rgba(255,255,255,0.6)';
            ctx.fillRect(wx + 16, wy + 14, 2, 2);
            ctx.fillRect(wx + 32, wy + 26, 2, 2);
          } else {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(wx + 12 + Math.sin(this.timeSec * 0.4) * 5, wy + 14, 22, 8);
            ctx.fillRect(wx + 40 - Math.sin(this.timeSec * 0.3) * 4, wy + 28, 18, 6);
          }
          ctx.strokeStyle = this.isDark ? '#334155' : '#cbd5e1';
          ctx.lineWidth = 3;
          ctx.strokeRect(wx, wy, winW, winH);
          ctx.beginPath();
          ctx.moveTo(wx + winW / 2, wy);
          ctx.lineTo(wx + winW / 2, wy + winH);
          ctx.moveTo(wx, wy + winH / 2);
          ctx.lineTo(wx + winW, wy + winH / 2);
          ctx.stroke();
        }

        // Tiny pixel potted plant on left corner of desk
        if (w >= 230) {
          const px0 = 22;
          const py0 = fy - 2;
          ctx.fillStyle = '#b45309';
          ctx.fillRect(px0, py0 - 12, 16, 12);
          ctx.fillStyle = '#d97706';
          ctx.fillRect(px0 - 2, py0 - 15, 20, 4);
          ctx.fillStyle = '#10b981';
          ctx.fillRect(px0 + 4, py0 - 24, 4, 10);
          ctx.fillRect(px0 + 9, py0 - 22, 4, 8);
          ctx.fillStyle = '#34d399';
          ctx.fillRect(px0 + 1, py0 - 21, 4, 6);
        }

        // Wood desk surface
        ctx.fillStyle = this.isDark ? '#272220' : '#f1e7d8';
        ctx.fillRect(0, fy, w, h - fy);
        ctx.fillStyle = this.isDark ? '#3f352e' : '#dfd0ba';
        ctx.fillRect(0, fy, w, 3);
      }
    }

    #drawShadow(ctx, x, y, rx) {
      ctx.save();
      ctx.fillStyle = this.isDark ? 'rgba(0, 0, 0, 0.36)' : 'rgba(15, 23, 42, 0.14)';
      ctx.beginPath();
      ctx.ellipse(x, y + 2, rx, Math.max(4, rx * 0.24), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    #drawBubble(ctx, x, y, text) {
      if (!text) return;
      ctx.save();
      ctx.font = '500 11.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      const clipped = text.length > 36 ? text.slice(0, 35) + '…' : text;
      const tw = ctx.measureText(clipped).width;
      const bw = Math.min(this.width - 16, tw + 18);
      const bh = 23;
      const bx = Math.max(8, Math.min(this.width - bw - 8, x - bw / 2));
      const by = Math.max(8, y - bh - 10);

      ctx.fillStyle = this.isDark ? 'rgba(30, 34, 48, 0.94)' : 'rgba(255, 255, 255, 0.96)';
      ctx.strokeStyle = this.isDark ? 'rgba(148, 163, 184, 0.3)' : 'rgba(15, 23, 42, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 9);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = this.isDark ? '#f1f5f9' : '#0f172a';
      ctx.textBaseline = 'middle';
      ctx.fillText(clipped, bx + 9, by + bh / 2);
      ctx.restore();
    }

    #renderCompanion(ctx, c) {
      const cy = this.floorY() + (c.yOff ?? -16);
      const scale = c.scale ?? 0.56;
      const petMeta = this.petsById.get(c.petId);
      const species = petMeta?.species || 'bot';
      const isHover = this.hoveredCompanion === c;
      const moveState = c.mood === 'idle' && c.targetX !== null
        ? (c.facing >= 0 ? 'walk-right' : 'walk-left')
        : c.mood;

      this.#drawShadow(ctx, c.x, cy, Math.round(24 * scale));
      drawProceduralPet(ctx, {
        species,
        x: c.x,
        y: cy,
        scale,
        state: moveState,
        facing: c.facing,
        timeSec: this.timeSec + c.x * 0.01,
      });

      // Role nameplate pill below companion (clickable!)
      ctx.save();
      const compact = this.width < 310;
      ctx.font = compact ? '600 9px -apple-system, BlinkMacSystemFont, sans-serif' : '600 10px -apple-system, BlinkMacSystemFont, sans-serif';
      const maxLen = compact ? 7 : 11;
      const label = c.role.length > maxLen ? c.role.slice(0, maxLen - 1) + '…' : c.role;
      const lw = ctx.measureText(label).width;
      const pw = lw + (compact ? 14 : 17);
      const ph = compact ? 14 : 16;
      const px = Math.max(4, Math.min(this.width - pw - 4, c.x - pw / 2));
      const py = cy + 4;
      c._pillW = pw;

      ctx.fillStyle = isHover
        ? 'rgba(59, 130, 246, 0.92)'
        : (this.isDark ? 'rgba(15, 23, 42, 0.82)' : 'rgba(255, 255, 255, 0.9)');
      ctx.strokeStyle = isHover ? '#60a5fa' : (this.isDark ? 'rgba(148,163,184,0.28)' : 'rgba(15,23,42,0.14)');
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(px, py, pw, ph, 8);
      ctx.fill();
      ctx.stroke();

      // Status dot
      ctx.fillStyle = MOOD_DOT_COLORS[c.mood] || '#64748b';
      ctx.beginPath();
      ctx.arc(px + (compact ? 5.5 : 7), py + ph / 2, compact ? 2.5 : 3, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = isHover ? '#ffffff' : (this.isDark ? '#e2e8f0' : '#1e293b');
      ctx.textBaseline = 'middle';
      ctx.fillText(label, px + (compact ? 10.5 : 13), py + ph / 2 + 0.5);
      ctx.restore();
    }

    #renderMainPet(ctx) {
      const fy = this.floorY() + 6;
      const baseMood = this.effectiveMainMood();
      const animState = Math.abs(this.main.vx) > 6
        ? (this.main.vx > 0 ? 'walk-right' : 'walk-left')
        : baseMood;

      const petMeta = this.petsById.get(this.main.petId);
      const scale = this.mainScale();
      const shadowRx = petMeta?.kind === 'spritesheet' ? Math.round(44 * scale) : Math.round(24 * scale);
      this.#drawShadow(ctx, this.main.x, fy, Math.max(18, shadowRx));

      let topY = fy - 76;

      if (petMeta?.kind === 'spritesheet') {
        const sheet = this.spriteCache.get(petMeta.id);
        let gazeAngle = null;
        if (animState === 'idle' && (this.pointer.inside || this.pointer.globalActive)) {
          const anchorX = this.main.x;
          const anchorY = fy - 208 * scale * (1 - (petMeta.gazeAnchor?.y ?? 0.3));
          const dx = this.pointer.x - anchorX;
          const dy = this.pointer.y - anchorY;
          if (Math.hypot(dx, dy) > 22) {
            gazeAngle = Math.atan2(dy, dx);
          }
        }
        const drawn = sheet?.draw(ctx, {
          x: this.main.x,
          y: fy,
          scale,
          state: animState,
          timeSec: this.timeSec,
          gazeAngle,
        });
        topY = fy - 208 * scale;
        if (!drawn) {
          // Graceful fallback while loading spritesheet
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

      // Speech bubble (transient reaction bubble takes precedence over live activity)
      let bubble = '';
      if (this.main.bubbleText && this.timeSec < this.main.bubbleUntil) {
        bubble = this.main.bubbleText;
      } else if (this.main.activity && baseMood !== 'idle') {
        bubble = this.main.activity;
      }
      if (bubble) {
        this.#drawBubble(ctx, this.main.x, topY, bubble);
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
      const visComps = [...this.#visibleCompanions()].sort((a, b) => (a.yOff ?? -16) - (b.yOff ?? -16));
      for (const c of visComps) {
        this.#renderCompanion(ctx, c);
      }

      // Render treats
      ctx.font = '18px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const tr of this.treats) {
        ctx.fillText(tr.icon, tr.x, tr.y);
      }
      ctx.textAlign = 'left';

      // Render main pet in foreground
      this.#renderMainPet(ctx);

      // Render particles
      ctx.save();
      ctx.font = '14px sans-serif';
      ctx.textAlign = 'center';
      for (const p of this.particles) {
        const alpha = Math.max(0, 1 - p.life / p.maxLife);
        ctx.globalAlpha = alpha;
        ctx.fillText(p.text, p.x, p.y);
      }
      ctx.restore();

      ctx.restore();
    }
  }

  scope.PetTerrarium = PetTerrarium;
})(typeof globalThis !== 'undefined' ? globalThis : window);
