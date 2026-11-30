/**
 * Sprite & Procedural Pixel-Art Renderer for Antigravity Pet.
 *
 * 1. Full Codex Pets v1 (8x9, 1536x1872) & v2 (8x11, 1536x2288) spritesheet compatibility:
 *    - Exact 192x208 grid slicing (or auto-derived cell size for custom sheets)
 *    - Offscreen alpha scan per row to detect real non-empty frame counts (zero blank frame flashes!)
 *    - Codex v2 16-angle mouse-cursor gaze tracking (rows 9 & 10)
 * 2. 4 Original Crisp Procedural Pixel-Art Companions (Mochi cat, Bibo bot, Kuro shiba, Pip penguin)
 *    with multi-frame walking, blinking, tails, and coding/review/thinking/error/sleep props.
 */
(function (scope) {
  // Standard Codex spritesheet row table
  const CODEX_ROWS = {
    idle: 0,
    'walk-right': 1,
    'walk-left': 2,
    waving: 3,
    jumping: 4,
    failed: 5,
    waiting: 6,
    working: 7,
    review: 8,
    sleeping: 6, // reuse calm waiting/resting row + floating Zzz
  };

  const CODEX_DEFAULT_FRAMES = [6, 8, 8, 4, 5, 8, 6, 6, 6, 8, 8];

  // Official Codex Pets non-uniform per-frame durations (ms) for organic breathing & bounce
  const CODEX_FRAME_TIMINGS = {
    idle: [280, 110, 110, 140, 140, 320],
    'walk-right': [120, 120, 120, 120, 120, 120, 120, 220],
    'walk-left': [120, 120, 120, 120, 120, 120, 120, 220],
    waving: [140, 140, 140, 280],
    jumping: [140, 140, 140, 140, 280],
    failed: [140, 140, 140, 140, 140, 140, 140, 240],
    waiting: [150, 150, 150, 150, 150, 260],
    working: [125, 110, 125, 110, 125, 170],
    review: [170, 150, 150, 170, 150, 240],
    sleeping: [360, 320, 320, 360, 320, 440],
  };

  function pickTimedFrame(state, timeSec, frameCount, customState = null, globalSlowdown = 1) {
    const n = Math.max(1, frameCount || 1);
    if (n === 1) return 0;

    let durations = null;
    if (Array.isArray(customState?.frameDurations) && customState.frameDurations.length > 0) {
      durations = customState.frameDurations;
    } else if (typeof customState?.timing === 'number' && customState.timing > 0) {
      durations = Array.from({ length: n }, () => customState.timing);
    } else {
      durations = CODEX_FRAME_TIMINGS[state] || null;
    }

    const scale = Math.max(0.25, Math.min(4, Number(customState?.slowdown ?? globalSlowdown) || 1));
    if (!durations || durations.length === 0) {
      return Math.floor((timeSec * 1000) / (150 * scale)) % n;
    }

    const fallback = durations[durations.length - 1] || 150;
    let total = 0;
    const active = new Array(n);
    for (let i = 0; i < n; i++) {
      const d = Math.max(30, (Number(durations[i]) || fallback) * scale);
      active[i] = d;
      total += d;
    }
    let pos = ((timeSec * 1000) % total + total) % total;
    for (let i = 0; i < n; i++) {
      if (pos < active[i]) return i;
      pos -= active[i];
    }
    return 0;
  }

  class CodexSpriteSheet {
    constructor(petMeta, resolvedUrl, onLoad) {
      this.meta = petMeta;
      this.url = resolvedUrl;
      this.onLoad = onLoad || null;
      this.img = new Image();
      this.loaded = false;
      this.error = false;
      this.cols = 8;
      this.rows = petMeta.spriteVersion >= 2 ? 11 : 9;
      this.cellW = 192;
      this.cellH = 208;
      this.rowFrames = [...CODEX_DEFAULT_FRAMES];
      this.hasGazeRows = false;
      this.contentTopFrac = 0.12;

      this.img.onload = () => {
        this.loaded = true;
        this.#analyzeGrid();
        try { this.onLoad?.(this); } catch {}
      };
      this.img.onerror = () => {
        this.error = true;
      };
      this.img.src = resolvedUrl;
    }

    #analyzeGrid() {
      const w = this.img.naturalWidth;
      const h = this.img.naturalHeight;
      if (!w || !h) return;

      // Exact Codex standard sizes (1536x2288 v2, 1536x1872 v1)
      if (w === 1536 && h === 2288) {
        this.cols = 8;
        this.rows = 11;
        this.cellW = 192;
        this.cellH = 208;
      } else if (w === 1536 && h === 1872) {
        this.cols = 8;
        this.rows = 9;
        this.cellW = 192;
        this.cellH = 208;
      } else {
        this.cols = 8;
        this.rows = Math.max(1, Math.round(h / (w / 8 * (208 / 192))));
        this.cellW = Math.floor(w / this.cols);
        this.cellH = Math.floor(h / this.rows);
      }

      // Scan downsampled alpha per cell so we NEVER animate over blank padding cells
      try {
        const probeW = 16;
        const probeH = 16;
        const off = document.createElement('canvas');
        off.width = probeW;
        off.height = probeH;
        const octx = off.getContext('2d', { willReadFrequently: true });
        const counts = [];
        for (let r = 0; r < this.rows; r++) {
          let validCols = 0;
          for (let c = 0; c < this.cols; c++) {
            octx.clearRect(0, 0, probeW, probeH);
            octx.drawImage(
              this.img,
              c * this.cellW,
              r * this.cellH,
              this.cellW,
              this.cellH,
              0,
              0,
              probeW,
              probeH
            );
            const data = octx.getImageData(0, 0, probeW, probeH).data;
            let opaquePixels = 0;
            for (let i = 3; i < data.length; i += 4) {
              if (data[i] > 20) opaquePixels++;
            }
            if (opaquePixels >= 3) {
              validCols = c + 1;
            }
            // Measure actual non-transparent top padding on idle frame (0, 0)
            if (r === 0 && c === 0) {
              let firstRow = probeH;
              for (let py = 0; py < probeH; py++) {
                let rowHit = false;
                for (let px = 0; px < probeW; px++) {
                  if (data[(py * probeW + px) * 4 + 3] > 28) {
                    rowHit = true;
                    break;
                  }
                }
                if (rowHit) {
                  firstRow = py;
                  break;
                }
              }
              if (firstRow < probeH) {
                this.contentTopFrac = Math.min(0.28, Math.max(0.02, firstRow / probeH));
              }
            }
          }
          counts.push(validCols || CODEX_DEFAULT_FRAMES[r] || 1);
        }
        this.rowFrames = counts;
        this.hasGazeRows = this.rows >= 11 && counts[9] >= 8 && counts[10] >= 8;
      } catch {
        // Fallback to Codex standard frame table
        this.hasGazeRows = this.rows >= 11;
      }
    }

    draw(ctx, { x, y, scale = 0.55, state = 'idle', timeSec = 0, gazeAngle = null }) {
      if (!this.loaded || this.error) return false;

      let row = CODEX_ROWS[state] ?? 0;
      let col = 0;

      // Support custom animation override from pet.json if declared
      const customState = this.meta.animation?.states?.[state];
      const globalSlowdown = this.meta.animation?.slowdown ?? 1;
      if (customState && typeof customState.row === 'number') {
        row = Math.min(this.rows - 1, Math.max(0, customState.row));
        const frames = Math.min(this.cols, customState.frames || this.rowFrames[row] || 1);
        col = pickTimedFrame(state, timeSec, frames, customState, globalSlowdown);
      } else if (state === 'idle' && this.hasGazeRows && gazeAngle !== null) {
        // Codex v2 16-direction pointer gaze (rows 9 & 10):
        // Cells run clockwise starting at 12 o'clock (UP = -pi/2 in screen atan2(dy, dx)).
        const fromTop = (((gazeAngle + Math.PI / 2) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        const idx = Math.round((fromTop / (Math.PI * 2)) * 16) % 16;
        row = idx < 8 ? 9 : 10;
        col = idx % 8;
      } else {
        row = Math.min(this.rows - 1, Math.max(0, row));
        const frames = Math.max(1, this.rowFrames[row] || 1);
        col = pickTimedFrame(state, timeSec, frames, customState, globalSlowdown);
      }

      const drawW = this.cellW * scale;
      const drawH = this.cellH * scale;
      const dx = Math.round(x - drawW / 2);
      const dy = Math.round(y - drawH);

      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(
        this.img,
        col * this.cellW,
        row * this.cellH,
        this.cellW,
        this.cellH,
        dx,
        dy,
        drawW,
        drawH
      );
      ctx.restore();

      // Add subtle floating Zzz when sleeping
      if (state === 'sleeping') {
        drawZzzParticles(ctx, x + drawW * 0.22, y - drawH * 0.78, timeSec);
      }
      return true;
    }
  }

  // -------------------------------------------------------------------------
  // Built-in Original Procedural Pixel-Art Pets (Crisp 16x16 style, 0 copyright risk)
  // -------------------------------------------------------------------------
  function px(ctx, ox, oy, p, gx, gy, gw, gh, color) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(ox + gx * p), Math.round(oy + gy * p), Math.round(gw * p), Math.round(gh * p));
  }

  function drawZzzParticles(ctx, x, y, t) {
    ctx.save();
    ctx.font = 'bold 11px ui-monospace, monospace';
    for (let i = 0; i < 3; i++) {
      const phase = (t * 0.6 + i * 0.33) % 1;
      const alpha = Math.sin(phase * Math.PI);
      ctx.fillStyle = `rgba(148, 163, 184, ${(alpha * 0.9).toFixed(2)})`;
      ctx.fillText(i === 2 ? 'Z' : 'z', x + i * 6 + Math.sin(t * 2 + i) * 3, y - phase * 22);
    }
    ctx.restore();
  }

  function drawStateProps(ctx, x, y, size, state, t) {
    const s = Math.max(0.45, size / 64);
    if (state === 'working') {
      // Scaled glowing mini pixel laptop in front of pet
      const lw = Math.round(20 * s);
      const lh = Math.round(13 * s);
      const lx = x - size * 0.62;
      const ly = y - size * 0.28;
      ctx.save();
      ctx.fillStyle = '#27272a';
      ctx.fillRect(lx, ly, lw, lh);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(lx + 1.5 * s, ly + 1.5 * s, lw - 3 * s, lh - 4 * s);
      ctx.fillStyle = '#e0f2fe';
      const w1 = (5 + ((Math.floor(t * 6) * 3) % 8)) * s;
      ctx.fillRect(lx + 3.5 * s, ly + 3.5 * s, w1, Math.max(1.2, 1.8 * s));
      ctx.fillRect(lx + 3.5 * s, ly + 6.5 * s, 10 * s, Math.max(1.2, 1.8 * s));
      ctx.fillStyle = '#52525b';
      ctx.fillRect(lx - 2 * s, ly + lh - 1, lw + 4 * s, Math.max(2, 2.5 * s));
      if (s >= 0.72) {
        const sparkY = ly - 5 - ((t * 16) % 12);
        ctx.font = `600 ${Math.round(9.5 * s)}px ui-monospace, monospace`;
        ctx.fillStyle = `rgba(96, 165, 250, ${(1 - ((t * 16) % 12) / 12).toFixed(2)})`;
        ctx.fillText('</>', lx + 2, sparkY);
      }
      ctx.restore();
    } else if (state === 'review') {
      // Scaled magnifying glass cleanly offset outside face
      const mx = x + size * 0.56 + Math.sin(t * 4) * 2.5 * s;
      const my = y - size * 0.46 + Math.cos(t * 3) * 2 * s;
      const rad = 6 * s;
      ctx.save();
      ctx.strokeStyle = '#60a5fa';
      ctx.lineWidth = Math.max(1.5, 2.2 * s);
      ctx.beginPath();
      ctx.arc(mx, my, rad, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(96, 165, 250, 0.2)';
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#71717a';
      ctx.beginPath();
      ctx.moveTo(mx + rad * 0.72, my + rad * 0.72);
      ctx.lineTo(mx + rad * 1.55, my + rad * 1.55);
      ctx.stroke();
      ctx.restore();
    } else if (state === 'waiting') {
      // Skip redundant pill on tiny subagent companions (nameplate already shows amber dot)
      if (s < 0.72) return;
      ctx.save();
      const bx = x + size * 0.36;
      const by = y - size * 0.94;
      const bw = 28 * s;
      const bh = 15 * s;
      ctx.fillStyle = 'rgba(24, 24, 27, 0.82)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx - 4 * s, by - bh + 2, bw, bh, 999);
      ctx.fill();
      ctx.stroke();
      for (let i = 0; i < 3; i++) {
        const bounce = Math.sin(t * 6 - i * 1.1) > 0.3 ? -1.8 * s : 0;
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.arc(bx + (3.5 + i * 6.5) * s, by - bh * 0.5 + 2 + bounce, 1.8 * s, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else if (state === 'failed') {
      ctx.save();
      const sy = y - size * 0.84 + ((t * 20) % 9) * s;
      ctx.fillStyle = '#60a5fa';
      ctx.beginPath();
      ctx.arc(x + size * 0.42, sy, 2.8 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = `700 ${Math.round(12 * s)}px -apple-system, sans-serif`;
      ctx.fillStyle = '#f87171';
      ctx.fillText('!', x - size * 0.48, y - size * 0.86 + Math.sin(t * 16) * 2 * s);
      ctx.restore();
    } else if (state === 'sleeping') {
      drawZzzParticles(ctx, x + size * 0.26, y - size * 0.85, t);
    } else if (state === 'jumping') {
      ctx.save();
      const off = Math.sin(t * 10) * 3.5 * s;
      ctx.fillStyle = 'rgba(251, 191, 36, 0.88)';
      for (const [dx, dy] of [[-size * 0.54, -size * 0.92 + off], [size * 0.44, -size * 0.88 - off]]) {
        const r = 3.5 * s;
        ctx.beginPath();
        ctx.moveTo(x + dx, y + dy - r);
        ctx.quadraticCurveTo(x + dx, y + dy, x + dx + r, y + dy);
        ctx.quadraticCurveTo(x + dx, y + dy, x + dx, y + dy + r);
        ctx.quadraticCurveTo(x + dx, y + dy, x + dx - r, y + dy);
        ctx.quadraticCurveTo(x + dx, y + dy, x + dx, y + dy - r);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawProceduralPet(ctx, { species = 'cat', x, y, scale = 1, state = 'idle', facing = 1, timeSec = 0 }) {
    const p = 4 * scale; // pixel unit (16x16 grid => 64px at scale=1)
    const isWalking = state === 'walk-left' || state === 'walk-right';
    const isJumping = state === 'jumping';
    const isWorking = state === 'working';
    const isSleeping = state === 'sleeping';
    const isFailed = state === 'failed';
    const isWaving = state === 'waving';

    const hop = isJumping
      ? -Math.abs(Math.sin(timeSec * 8)) * 16 * scale
      : isWalking
        ? -Math.abs(Math.sin(timeSec * 12)) * 3 * scale
        : isWorking
          ? Math.sin(timeSec * 16) * 1.2 * scale
          : Math.sin(timeSec * 3.2) * 1.4 * scale;

    const shake = isFailed ? Math.sin(timeSec * 28) * 2 * scale : 0;
    const step = isWalking ? Math.floor(timeSec * 10) % 2 : 0;
    const blink = !isSleeping && !isFailed && (timeSec % 4.2) > 4.04;

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(Math.round(x + shake), Math.round(y + hop));
    if (facing < 0) ctx.scale(-1, 1);

    const ox = -8 * p;
    const oy = -15 * p;

    if (species === 'cat') {
      // Mochi — Cozy Pixel Calico Cat
      const body = '#fff7ed';
      const patch1 = '#f59e0b';
      const patch2 = '#44403c';
      const outline = '#292524';
      const cheek = '#fda4af';

      // Tail wag
      const tailWag = Math.round(Math.sin(timeSec * (isWorking ? 10 : 4)) * 1.2);
      px(ctx, ox, oy, p, 12, 8 + tailWag, 2, 2, patch1);
      px(ctx, ox, oy, p, 13, 6 + tailWag, 2, 3, patch2);

      // Ears
      px(ctx, ox, oy, p, 3, 1, 3, 3, patch1);
      px(ctx, ox, oy, p, 4, 2, 1, 1, cheek);
      px(ctx, ox, oy, p, 10, 1, 3, 3, patch2);
      px(ctx, ox, oy, p, 11, 2, 1, 1, cheek);

      // Head + body
      px(ctx, ox, oy, p, 3, 3, 10, 6, body);
      px(ctx, ox, oy, p, 3, 3, 4, 2, patch1);
      px(ctx, ox, oy, p, 9, 3, 4, 2, patch2);
      px(ctx, ox, oy, p, 4, 9, 8, 5, body);
      px(ctx, ox, oy, p, 9, 9, 3, 3, patch1);

      // Collar
      px(ctx, ox, oy, p, 4, 9, 8, 1, '#ef4444');
      px(ctx, ox, oy, p, 7, 9, 2, 1, '#facc15');

      // Eyes
      if (isSleeping || blink) {
        px(ctx, ox, oy, p, 5, 6, 2, 1, outline);
        px(ctx, ox, oy, p, 9, 6, 2, 1, outline);
      } else if (isFailed) {
        px(ctx, ox, oy, p, 5, 5, 1, 2, outline);
        px(ctx, ox, oy, p, 6, 6, 1, 1, outline);
        px(ctx, ox, oy, p, 9, 6, 1, 1, outline);
        px(ctx, ox, oy, p, 10, 5, 1, 2, outline);
      } else if (isJumping || isWaving) {
        px(ctx, ox, oy, p, 5, 5, 2, 1, outline);
        px(ctx, ox, oy, p, 9, 5, 2, 1, outline);
      } else {
        px(ctx, ox, oy, p, 5, 5, 2, 2, outline);
        px(ctx, ox, oy, p, 9, 5, 2, 2, outline);
        px(ctx, ox, oy, p, 5, 5, 1, 1, '#ffffff');
        px(ctx, ox, oy, p, 9, 5, 1, 1, '#ffffff');
      }
      // Cheeks & nose
      px(ctx, ox, oy, p, 4, 7, 1, 1, cheek);
      px(ctx, ox, oy, p, 11, 7, 1, 1, cheek);
      px(ctx, ox, oy, p, 7, 7, 2, 1, '#fb7185');

      // Waving paw / typing paws
      if (isWaving) {
        const waveY = Math.round(Math.sin(timeSec * 14));
        px(ctx, ox, oy, p, 12, 7 + waveY, 2, 3, body);
      } else if (isWorking) {
        const tap = Math.floor(timeSec * 14) % 2;
        px(ctx, ox, oy, p, 2, 10 + tap, 2, 2, body);
      }

      // Feet
      px(ctx, ox, oy, p, 4 + step, 14, 2, 1, patch2);
      px(ctx, ox, oy, p, 10 - step, 14, 2, 1, patch1);
    } else if (species === 'bot') {
      // Bibo — Mini Pixel Astro-Bot
      const shell = '#e2e8f0';
      const shade = '#94a3b8';
      const visor = '#0f172a';
      const glow = isFailed ? '#ef4444' : isJumping ? '#34d399' : isWorking ? '#38bdf8' : '#60a5fa';

      // Antenna
      px(ctx, ox, oy, p, 7, 0, 2, 2, glow);
      px(ctx, ox, oy, p, 7.5, 2, 1, 2, shade);

      // Head
      px(ctx, ox, oy, p, 3, 4, 10, 6, shell);
      px(ctx, ox, oy, p, 2, 6, 1, 2, shade);
      px(ctx, ox, oy, p, 13, 6, 1, 2, shade);
      px(ctx, ox, oy, p, 4, 5, 8, 4, visor);

      // Visor Eyes
      if (isSleeping || blink) {
        px(ctx, ox, oy, p, 5, 7, 2, 1, glow);
        px(ctx, ox, oy, p, 9, 7, 2, 1, glow);
      } else if (isFailed) {
        px(ctx, ox, oy, p, 5, 6, 2, 2, '#ef4444');
        px(ctx, ox, oy, p, 9, 6, 2, 2, '#ef4444');
      } else {
        px(ctx, ox, oy, p, 5, 6, 2, 2, glow);
        px(ctx, ox, oy, p, 9, 6, 2, 2, glow);
      }

      // Torso + chest core
      px(ctx, ox, oy, p, 4, 10, 8, 4, shade);
      px(ctx, ox, oy, p, 5, 10, 6, 3, shell);
      px(ctx, ox, oy, p, 7, 11, 2, 1, glow);

      // Arms
      const armY = isWaving ? Math.round(Math.sin(timeSec * 14)) - 2 : 0;
      px(ctx, ox, oy, p, 2, 10, 2, 3, shade);
      px(ctx, ox, oy, p, 12, 10 + armY, 2, 3, shade);

      // Hover thruster flame
      const flame = Math.floor(timeSec * 16) % 2;
      px(ctx, ox, oy, p, 6, 14, 4, 1, '#38bdf8');
      px(ctx, ox, oy, p, 7, 15, 2, flame ? 1 : 0.5, '#facc15');
    } else if (species === 'shiba') {
      // Kuro — Pixel Shiba Inu
      const fur = '#f97316';
      const cream = '#fef3c7';
      const dark = '#1c1917';

      // Curled tail
      const wag = Math.round(Math.sin(timeSec * (isJumping ? 16 : 6)));
      px(ctx, ox, oy, p, 12, 8 + wag, 2, 3, fur);
      px(ctx, ox, oy, p, 11, 7 + wag, 2, 1, cream);

      // Pointy ears
      px(ctx, ox, oy, p, 3, 1, 3, 3, fur);
      px(ctx, ox, oy, p, 4, 2, 1, 1, cream);
      px(ctx, ox, oy, p, 10, 1, 3, 3, fur);
      px(ctx, ox, oy, p, 11, 2, 1, 1, cream);

      // Head & white snout cheeks
      px(ctx, ox, oy, p, 3, 3, 10, 6, fur);
      px(ctx, ox, oy, p, 4, 6, 8, 3, cream);
      // Eyebrows (classic shiba dots!)
      px(ctx, ox, oy, p, 5, 4, 1, 1, cream);
      px(ctx, ox, oy, p, 10, 4, 1, 1, cream);

      // Eyes / Sunglasses on celebrate!
      if (isJumping) {
        px(ctx, ox, oy, p, 4, 5, 8, 2, dark);
        px(ctx, ox, oy, p, 5, 5, 2, 1, '#38bdf8');
        px(ctx, ox, oy, p, 9, 5, 2, 1, '#38bdf8');
      } else if (isSleeping || blink) {
        px(ctx, ox, oy, p, 5, 6, 2, 1, dark);
        px(ctx, ox, oy, p, 9, 6, 2, 1, dark);
      } else {
        px(ctx, ox, oy, p, 5, 5, 2, 2, dark);
        px(ctx, ox, oy, p, 9, 5, 2, 2, dark);
      }
      px(ctx, ox, oy, p, 7, 7, 2, 1, dark);

      // Body + green bandana
      px(ctx, ox, oy, p, 4, 9, 8, 5, fur);
      px(ctx, ox, oy, p, 5, 10, 6, 4, cream);
      px(ctx, ox, oy, p, 4, 9, 8, 1, '#10b981');
      px(ctx, ox, oy, p, 4 + step, 14, 2, 1, cream);
      px(ctx, ox, oy, p, 10 - step, 14, 2, 1, cream);
    } else {
      // Pip — Pixel Penguin in Scarf
      const navy = '#1e293b';
      const belly = '#f8fafc';
      const beak = '#f59e0b';
      const scarf = '#06b6d4';

      px(ctx, ox, oy, p, 4, 2, 8, 12, navy);
      px(ctx, ox, oy, p, 5, 4, 6, 9, belly);
      px(ctx, ox, oy, p, 4, 2, 8, 3, navy);

      // Eyes & beak
      if (isSleeping || blink) {
        px(ctx, ox, oy, p, 5, 5, 2, 1, navy);
        px(ctx, ox, oy, p, 9, 5, 2, 1, navy);
      } else {
        px(ctx, ox, oy, p, 5, 5, 2, 2, navy);
        px(ctx, ox, oy, p, 9, 5, 2, 2, navy);
        px(ctx, ox, oy, p, 5, 5, 1, 1, '#fff');
        px(ctx, ox, oy, p, 9, 5, 1, 1, '#fff');
      }
      px(ctx, ox, oy, p, 7, 6, 2, 2, beak);

      // Scarf
      px(ctx, ox, oy, p, 4, 8, 8, 2, scarf);
      px(ctx, ox, oy, p, 10, 10, 2, 2, scarf);

      // Flapping wings
      const flap = isWaving || isJumping ? -2 : Math.round(Math.sin(timeSec * 6) * 0.6);
      px(ctx, ox, oy, p, 2, 9 + flap, 2, 4, navy);
      px(ctx, ox, oy, p, 12, 9 + flap, 2, 4, navy);

      // Orange feet
      px(ctx, ox, oy, p, 4 + step, 14, 3, 1, beak);
      px(ctx, ox, oy, p, 9 - step, 14, 3, 1, beak);
    }

    ctx.restore();
    drawStateProps(ctx, x, y + hop, 64 * scale, state, timeSec);
  }

  scope.PetSprites = {
    CodexSpriteSheet,
    drawProceduralPet,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
