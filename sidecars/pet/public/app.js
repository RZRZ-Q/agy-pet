/**
 * Antigravity Pet Frontend Controller
 * Connects live multi-session tracker, Codex-style proactive alerts, quick reply,
 * Sidecar SSE jump bridge, theme sync, care interactions, and Wardrobe.
 */
(() => {
  const I18N = window.PetI18n;
  const t = I18N.t;
  const $ = (id) => document.getElementById(id);

  const urlParams = new URLSearchParams(location.search);
  const urlToken = urlParams.get('token') || '';
  const isOverlay = urlParams.get('overlay') === '1';
  const isSidecarIframe = window.parent && window.parent !== window;
  const convId = () => window.sidecar?.conversationId || urlParams.get('conversationId') || '';

  const canvasEl = $('terrarium');
  const petNameEl = $('pet-name');
  const petLevelEl = $('pet-level');
  const moodPillEl = $('mood-pill');
  const moodLabelEl = $('mood-label');
  const xpFillEl = $('xp-fill');
  const xpTextEl = $('xp-text');
  const affinityTextEl = $('affinity-text');
  const sessionStatEl = $('session-stat');
  const hudSessDotEl = $('hud-sess-dot');
  const hudSessBtnEl = $('hud-sessions-btn');
  const hoverHintEl = $('hover-hint');

  const sessionPillEl = $('session-pill');
  const pillDotEl = $('pill-dot');
  const pillTextEl = $('pill-text');
  const pillBadgeEl = $('pill-badge');
  const pillCaretEl = $('pill-caret');

  const sessionPopoverEl = $('session-popover');
  const popSummaryEl = $('pop-summary');
  const sessionListEl = $('session-list');
  const btnSoundEl = $('btn-sound');
  const popCloseEl = $('pop-close');

  const statusAlertEl = $('status-alert');
  const alertIconEl = $('alert-icon');
  const alertBodyEl = $('alert-body');
  const alertTitleEl = $('alert-title');
  const alertTextEl = $('alert-text');
  const alertJumpEl = $('alert-jump');
  const alertCloseEl = $('alert-close');

  const drawerBackdropEl = $('drawer-backdrop');
  const drawerEl = $('wardrobe-drawer');
  const petGridEl = $('pet-grid');
  const chkSubagents = $('chk-subagents');
  const btnDemoSwarm = $('btn-demo-swarm');
  const btnOverlay = $('btn-overlay');
  const hatchInputEl = $('hatch-input');
  const toastEl = $('toast');

  const SCENES = ['desk', 'garden', 'night'];
  const forcedScene = urlParams.get('scene') || '';
  const forcedPet = urlParams.get('pet') || '';

  let currentSnapshot = null;
  let demoSwarmOn = false;
  let previewMood = '';
  let overlayRunning = false;
  let popoverOpen = false;
  let openReplySessionId = '';
  let highlightedSubId = '';
  let lastSeenAlertId = 0;
  let alertsBootstrapped = false;
  let unreadAlertCount = 0;
  let activeAlertTarget = null;
  let alertHideTimer = null;
  let toastTimer = null;

  function postNative(payload) {
    try {
      window.webkit?.messageHandlers?.petOverlay?.postMessage(payload);
    } catch {}
  }

  function withTokenUrl(path) {
    if (!urlToken) return path;
    const sep = path.includes('?') ? '&' : '?';
    return `${path}${sep}token=${encodeURIComponent(urlToken)}`;
  }

  async function apiGet(path) {
    const res = await window.sidecar.fetch(path, { method: 'GET' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  async function apiPost(path, body = {}) {
    const res = await window.sidecar.fetch(path, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  function showToast(msg, ms = 2200) {
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add('hidden'), ms);
  }

  // Gentle 2-note Web Audio chime for Codex-style status alerts (when enabled)
  function playAlertChime(kind) {
    if (!currentSnapshot?.profile?.soundEnabled) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const notes = kind === 'error' ? [440, 330] : [659.25, 880];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.001, ctx.currentTime + i * 0.09);
        gain.gain.exponentialRampToValueAtTime(0.06, ctx.currentTime + i * 0.09 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.09 + 0.18);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + i * 0.09);
        osc.stop(ctx.currentTime + i * 0.09 + 0.19);
      });
      setTimeout(() => ctx.close().catch(() => {}), 500);
    } catch {}
  }

  // -------------------------------------------------------------------------
  // Theme Sync
  // -------------------------------------------------------------------------
  let isLightTheme = false;

  function parseLuminance(str) {
    if (!str) return null;
    const s = str.trim();
    let r, g, b;
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
    if (hex) {
      const h = hex[1];
      if (h.length === 3) {
        r = parseInt(h[0] + h[0], 16);
        g = parseInt(h[1] + h[1], 16);
        b = parseInt(h[2] + h[2], 16);
      } else {
        r = parseInt(h.slice(0, 2), 16);
        g = parseInt(h.slice(2, 4), 16);
        b = parseInt(h.slice(4, 6), 16);
      }
    } else {
      const rgb = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(s);
      if (!rgb) return null;
      r = Number(rgb[1]);
      g = Number(rgb[2]);
      b = Number(rgb[3]);
    }
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  }

  function syncTheme() {
    const forced = (urlParams.get('theme') || '').toLowerCase();
    const bgRaw = getComputedStyle(document.documentElement).getPropertyValue('--background').trim();
    const lum = parseLuminance(bgRaw);
    if (forced === 'light' || forced === 'dark') {
      isLightTheme = forced === 'light';
    } else if (lum !== null && !isOverlay) {
      isLightTheme = lum > 0.55;
    } else if (window.matchMedia) {
      isLightTheme = window.matchMedia('(prefers-color-scheme: light)').matches;
    }
    document.documentElement.dataset.theme = isLightTheme ? 'light' : 'dark';
    terrarium.setTheme(!isLightTheme);
  }

  window.addEventListener('message', (e) => {
    if (e.data?.type === 'theme-change') requestAnimationFrame(syncTheme);
  });

  // -------------------------------------------------------------------------
  // Cross-Session / Subagent Jump & Quick Reply
  // -------------------------------------------------------------------------
  async function focusConversation(targetId, parentId = '', labelTitle = '') {
    if (!targetId || targetId.startsWith('demo-')) return;

    // 1. Direct Sidecar host jump when inside Antigravity iframe
    if (isSidecarIframe && window.sidecar?.ui?.toggleConversation) {
      window.sidecar.ui.toggleConversation(targetId);
      if (labelTitle) showToast(t('toastJumped', { title: labelTitle.slice(0, 18) }), 1600);
      return;
    }

    // 2. Floating Overlay -> Sidecar SSE <5ms Bridge + bring Antigravity frontmost
    postNative({ type: 'activateAntigravity' });
    try {
      const res = await apiPost('/api/ui/focus', {
        conversationId: targetId,
        parentConversationId: parentId || '',
      });
      if (res.bridged) {
        if (labelTitle) showToast(t('toastJumped', { title: labelTitle.slice(0, 18) }), 1600);
      } else {
        showToast(t('toastBridgeHint'), 2600);
      }
    } catch {}
  }

  async function sendQuickReply(session, text) {
    const msg = String(text || '').trim();
    if (!msg || !session?.id) return;
    try {
      await apiPost('/api/sessions/reply', {
        conversationId: session.id,
        projectId: session.projectId || '',
        message: msg,
      });
      openReplySessionId = '';
      postNative({ type: 'focusInput', active: false });
      showToast(t('toastReplySent', { title: (session.title || '').slice(0, 16) }), 2000);
      await pollState();
    } catch (err) {
      showToast(`Error: ${err.message}`, 2200);
    }
  }

  // -------------------------------------------------------------------------
  // Sidecar Host SSE Listener (enables <5ms jump from Floating Overlay!)
  // -------------------------------------------------------------------------
  if (isSidecarIframe && !isOverlay && typeof EventSource !== 'undefined') {
    const connectBridge = () => {
      const vis = window.innerWidth > 0 && window.innerHeight > 0 ? '1' : '0';
      const es = new EventSource(withTokenUrl(`/api/ui/events?visible=${vis}`));
      es.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'focus-conversation' && msg.conversationId && window.sidecar?.ui?.toggleConversation) {
            window.sidecar.ui.toggleConversation(msg.conversationId);
          }
        } catch {}
      };
      es.onerror = () => {
        es.close();
        setTimeout(connectBridge, 3000);
      };
    };
    connectBridge();
  }

  // -------------------------------------------------------------------------
  // Terrarium Instance
  // -------------------------------------------------------------------------
  const terrarium = new window.PetTerrarium(canvasEl, {
    onOverlayPointerDown() {
      postNative({ type: 'beginPossibleDrag' });
    },
    async onPatMain() {
      showToast(t('toastPat'), 1500);
      try {
        applySnapshot(await apiPost('/api/interact', { action: 'pet', conversationId: convId() }));
      } catch {}
    },
    async onEatTreat() {
      showToast(t('toastFeed'), 1500);
      try {
        applySnapshot(await apiPost('/api/interact', { action: 'feed', conversationId: convId() }));
      } catch {}
    },
    onClickCompanion(sub) {
      if (!sub) return;
      if (sub.conversationId && !sub.conversationId.startsWith('demo-')) {
        highlightedSubId = sub.conversationId;
        // Jump directly to subagent conversation AND open popover if user wants details
        focusConversation(sub.conversationId, sub.parentConversationId || '', sub.role);
        if (isOverlay && !popoverOpen && sub.lastText) {
          showStatusAlert({
            kind: 'subagent',
            conversationId: sub.conversationId,
            parentConversationId: sub.parentConversationId || '',
            title: sub.role,
            text: sub.activity || sub.lastText,
          }, 5000);
        } else if (popoverOpen && currentSnapshot) {
          renderSessionPopover(currentSnapshot);
        }
      } else {
        showToast(`${sub.role}: ${sub.activity || moodText(sub.mood)}`, 1800);
      }
    },
  });

  new ResizeObserver(() => terrarium.resize()).observe(canvasEl.parentElement);

  canvasEl.addEventListener('pointermove', () => {
    const sub = terrarium.hoveredCompanion;
    if (sub) {
      hoverHintEl.textContent = sub.conversationId.startsWith('demo-')
        ? `${sub.role} · ${moodText(sub.mood)}`
        : `${sub.role} — ${t('clickToOpenSub')}`;
      hoverHintEl.classList.remove('hidden');
    } else {
      hoverHintEl.classList.add('hidden');
    }
  });
  canvasEl.addEventListener('pointerleave', () => hoverHintEl.classList.add('hidden'));

  // -------------------------------------------------------------------------
  // Multi-Session Pill, Proactive Alerts & Expandable Popover
  // -------------------------------------------------------------------------
  function formatAge(ms) {
    if (!ms) return '';
    const sec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    if (sec < 35) return I18N.lang === 'zh' ? '刚刚' : 'now';
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min}m`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}h`;
    return `${Math.floor(hr / 24)}d`;
  }

  function showStatusAlert(alert, durationMs = 8500) {
    if (!alert || !statusAlertEl) return;
    activeAlertTarget = alert;
    const iconMap = { completed: '✅', waiting: '💬', error: '⚠️', subagent: '🤖' };
    const prefixMap = {
      completed: t('alertDone'),
      waiting: t('alertWait'),
      error: t('alertErr'),
      subagent: t('alertSub'),
    };
    alertIconEl.textContent = iconMap[alert.kind] || '✨';
    alertTitleEl.textContent = `${prefixMap[alert.kind] || ''} · ${alert.title || ''}`;
    alertTextEl.textContent = alert.text || '';
    statusAlertEl.classList.remove('hidden');
    clearTimeout(alertHideTimer);
    alertHideTimer = setTimeout(() => {
      statusAlertEl.classList.add('hidden');
      syncNativeBounds();
    }, durationMs);
    syncNativeBounds();
  }

  alertBodyEl?.addEventListener('click', () => {
    if (!activeAlertTarget) return;
    statusAlertEl.classList.add('hidden');
    setPopoverOpen(true);
    openReplySessionId = activeAlertTarget.parentConversationId || activeAlertTarget.conversationId;
    if (currentSnapshot) renderSessionPopover(currentSnapshot);
  });

  alertJumpEl?.addEventListener('click', () => {
    if (!activeAlertTarget) return;
    statusAlertEl.classList.add('hidden');
    focusConversation(
      activeAlertTarget.conversationId,
      activeAlertTarget.parentConversationId || '',
      activeAlertTarget.title
    );
    syncNativeBounds();
  });

  alertCloseEl?.addEventListener('click', () => {
    statusAlertEl.classList.add('hidden');
    syncNativeBounds();
  });

  function setPopoverOpen(next) {
    popoverOpen = Boolean(next);
    sessionPopoverEl.classList.toggle('hidden', !popoverOpen);
    if (pillCaretEl) pillCaretEl.textContent = popoverOpen ? '▴' : '▾';
    if (popoverOpen) {
      unreadAlertCount = 0;
      pillBadgeEl?.classList.add('hidden');
      if (currentSnapshot) renderSessionPopover(currentSnapshot);
    } else {
      openReplySessionId = '';
      postNative({ type: 'focusInput', active: false });
    }
    postNative({ type: 'setExpanded', expanded: popoverOpen });
    requestAnimationFrame(() => {
      terrarium.resize();
      syncNativeBounds();
    });
  }

  sessionPillEl?.addEventListener('click', () => setPopoverOpen(!popoverOpen));
  hudSessBtnEl?.addEventListener('click', () => setPopoverOpen(!popoverOpen));
  popCloseEl?.addEventListener('click', () => setPopoverOpen(false));

  btnSoundEl?.addEventListener('click', async () => {
    const next = !currentSnapshot?.profile?.soundEnabled;
    try {
      applySnapshot(await apiPost('/api/interact', { action: 'toggle-sound', enabled: next, conversationId: convId() }));
      showToast(next ? t('soundOn') : t('soundOff'), 1500);
    } catch {}
  });

  function renderSessionPopover(snap) {
    if (!sessionListEl) return;
    // Preserve active typing inside quick-reply input!
    if (document.activeElement && document.activeElement.classList.contains('reply-input')) {
      return;
    }

    const sum = snap.sessionSummary || { running: 0, total: 0 };
    popSummaryEl.textContent = t('popHeader', { run: sum.running || 0, total: sum.total || 0 });
    btnSoundEl.textContent = snap.profile?.soundEnabled ? '🔔' : '🔕';

    sessionListEl.innerHTML = '';
    const sessions = snap.sessions || [];

    for (const sess of sessions) {
      const card = document.createElement('div');
      card.className = `sess-card${sess.isFocused ? ' focused' : ''}`;

      const top = document.createElement('div');
      top.className = 'sess-top';

      const dot = document.createElement('span');
      dot.className = `pill-dot ${sess.status || 'idle'}`;

      const title = document.createElement('div');
      title.className = 'sess-title';
      title.textContent = sess.title || sess.id;
      title.title = sess.title || sess.id;
      title.addEventListener('click', () => focusConversation(sess.id, '', sess.title));

      const age = document.createElement('span');
      age.className = 'sess-age';
      age.textContent = formatAge(sess.updatedAt);

      const btns = document.createElement('div');
      btns.className = 'sess-btns';

      const jumpBtn = document.createElement('button');
      jumpBtn.type = 'button';
      jumpBtn.className = 'sess-act-btn primary';
      jumpBtn.textContent = t('btnLocate');
      jumpBtn.addEventListener('click', () => focusConversation(sess.id, '', sess.title));

      const replyBtn = document.createElement('button');
      replyBtn.type = 'button';
      replyBtn.className = 'sess-act-btn';
      replyBtn.textContent = t('btnReply');
      replyBtn.addEventListener('click', () => {
        openReplySessionId = openReplySessionId === sess.id ? '' : sess.id;
        renderSessionPopover(snap);
        if (openReplySessionId === sess.id) {
          requestAnimationFrame(() => {
            const inp = card.querySelector('.reply-input');
            if (inp) {
              postNative({ type: 'focusInput', active: true });
              inp.focus();
            }
          });
        } else {
          postNative({ type: 'focusInput', active: false });
        }
      });

      btns.append(jumpBtn, replyBtn);
      top.append(dot, title, age, btns);
      card.appendChild(top);

      // Status / latest activity subtitle
      const statusLabelMap = {
        running: t('statusRunning'),
        waiting: t('statusWaiting'),
        completed: t('statusDone'),
        error: t('statusError'),
        idle: t('statusIdle'),
      };
      const sublineText = sess.activity
        ? `${statusLabelMap[sess.status] || ''} · ${sess.activity}`
        : (statusLabelMap[sess.status] || '');
      if (sublineText) {
        const subline = document.createElement('div');
        subline.className = 'sess-subline';
        subline.textContent = sublineText;
        card.appendChild(subline);
      }

      // Nested Subagent / Swarm tree (matches the mini pixel companions!)
      if (Array.isArray(sess.subagents) && sess.subagents.length > 0) {
        const tree = document.createElement('div');
        tree.className = 'sub-tree';
        for (const sub of sess.subagents.slice(-4)) {
          const srow = document.createElement('div');
          srow.className = `sub-row${sub.conversationId === highlightedSubId ? ' highlight' : ''}`;

          const sdot = document.createElement('span');
          sdot.className = `pill-dot ${sub.active ? 'running' : 'idle'}`;

          const srole = document.createElement('span');
          srole.className = 'sub-role';
          srole.textContent = sub.role;

          const sinfo = document.createElement('span');
          sinfo.className = 'sub-info';
          sinfo.textContent = sub.activity || sub.lastText || moodText(sub.mood);
          sinfo.title = sub.lastText || sub.activity || '';

          const sjump = document.createElement('button');
          sjump.type = 'button';
          sjump.className = 'sess-act-btn';
          sjump.textContent = t('btnLocate');
          sjump.addEventListener('click', () => {
            focusConversation(sub.conversationId, sess.id, sub.role);
          });

          srow.append(sdot, srole, sinfo, sjump);
          tree.appendChild(srow);
        }
        card.appendChild(tree);
      }

      // Inline Quick Reply input + 1-tap quick chips
      if (openReplySessionId === sess.id) {
        const rbox = document.createElement('div');
        rbox.className = 'reply-box';

        const rrow = document.createElement('div');
        rrow.className = 'reply-row';

        const inp = document.createElement('input');
        inp.type = 'text';
        inp.className = 'reply-input';
        inp.placeholder = t('replyPlaceholder');
        inp.addEventListener('focus', () => postNative({ type: 'focusInput', active: true }));
        inp.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter' && !ev.isComposing) {
            ev.preventDefault();
            sendQuickReply(sess, inp.value);
          } else if (ev.key === 'Escape') {
            openReplySessionId = '';
            postNative({ type: 'focusInput', active: false });
            renderSessionPopover(snap);
          }
        });

        const sendB = document.createElement('button');
        sendB.type = 'button';
        sendB.className = 'reply-send';
        sendB.textContent = t('btnSend');
        sendB.addEventListener('click', () => sendQuickReply(sess, inp.value));

        rrow.append(inp, sendB);

        const chips = document.createElement('div');
        chips.className = 'quick-chips';
        const presets = I18N.lang === 'zh'
          ? ['继续', '可以，按这个做', '跑一下测试验证']
          : ['Continue', 'Looks good, go ahead', 'Run tests and verify'];
        for (const phrase of presets) {
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = 'q-chip';
          chip.textContent = phrase;
          chip.addEventListener('click', () => sendQuickReply(sess, phrase));
          chips.appendChild(chip);
        }

        rbox.append(rrow, chips);
        card.appendChild(rbox);
      }

      sessionListEl.appendChild(card);
    }
  }

  // -------------------------------------------------------------------------
  // UI Rendering from Snapshot
  // -------------------------------------------------------------------------
  function moodText(mood) {
    const map = {
      idle: 'moodIdle',
      waiting: 'moodWaiting',
      working: 'moodWorking',
      review: 'moodReview',
      jumping: 'moodJumping',
      waving: 'moodWaving',
      failed: 'moodFailed',
      sleeping: 'moodSleeping',
    };
    return t(map[mood] || 'moodIdle');
  }

  function displayPetName(pet) {
    if (!pet) return 'Pet';
    if (I18N.lang === 'zh' && pet.displayNameZh) return pet.displayNameZh;
    return pet.displayName || pet.id;
  }

  function sourceBadgeLabel(src) {
    if (src === 'codex') return t('sourceCodex');
    if (src === 'hatched') return t('sourceHatched');
    if (src === 'custom') return t('sourceCustom');
    return t('sourceBuiltin');
  }

  function buildDemoCompanions() {
    return [
      { conversationId: 'demo-1', role: 'Researcher', petId: 'builtin:bibo', mood: 'review', activity: 'Searching docs...', active: true },
      { conversationId: 'demo-2', role: 'Tester', petId: 'builtin:kuro', mood: 'working', activity: 'Running pytest...', active: true },
      { conversationId: 'demo-3', role: 'Reviewer', petId: 'builtin:pip', mood: 'waiting', activity: 'Checking diff...', active: true },
    ];
  }

  function renderPetGrid(snap) {
    petGridEl.innerHTML = '';
    const activeId = forcedPet || snap.profile?.activePetId;
    for (const pet of snap.pets || []) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `pet-card${pet.id === activeId ? ' active' : ''}`;

      const dot = document.createElement('span');
      dot.className = 'pet-dot';
      dot.style.background = /^#[0-9a-f]{3,8}$/i.test(pet.accent || '') ? pet.accent : '#3b82f6';

      const meta = document.createElement('div');
      meta.className = 'pet-card-meta';

      const nameRow = document.createElement('div');
      nameRow.className = 'pet-card-name';

      const nameSpan = document.createElement('span');
      nameSpan.textContent = displayPetName(pet);

      const badge = document.createElement('span');
      const safeSource = ['codex', 'hatched', 'custom', 'builtin'].includes(pet.source) ? pet.source : 'builtin';
      badge.className = `src-badge ${safeSource}`;
      badge.textContent = sourceBadgeLabel(safeSource);

      nameRow.append(nameSpan, badge);

      const desc = document.createElement('div');
      desc.className = 'pet-card-desc';
      desc.textContent = (I18N.lang === 'zh' && pet.descriptionZh) ? pet.descriptionZh : (pet.description || '');

      meta.append(nameRow, desc);
      btn.append(dot, meta);

      btn.addEventListener('click', async () => {
        try {
          const next = await apiPost('/api/interact', {
            action: 'select-pet',
            petId: pet.id,
            conversationId: convId(),
          });
          applySnapshot(next);
        } catch {}
      });
      petGridEl.appendChild(btn);
    }
  }

  function computeInteractiveRects() {
    const rects = [];
    const cRect = canvasEl.getBoundingClientRect();
    const hb = terrarium.getMainHitbox();
    rects.push({
      x: Math.round(cRect.left + hb.x - 8),
      y: Math.round(cRect.top + hb.y - 8),
      w: Math.round(hb.w + 16),
      h: Math.round(hb.h + 16),
    });
    if (terrarium.companions.length > 0) {
      rects.push({
        x: 6,
        y: Math.round(cRect.top + cRect.height * 0.42),
        w: Math.round(window.innerWidth - 12),
        h: Math.round(cRect.height * 0.56),
      });
    }
    for (const el of [sessionPillEl, statusAlertEl, sessionPopoverEl]) {
      if (el && !el.classList.contains('hidden')) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          rects.push({
            x: Math.round(r.left - 4),
            y: Math.round(r.top - 4),
            w: Math.round(r.width + 8),
            h: Math.round(r.height + 8),
          });
        }
      }
    }
    return rects;
  }

  function syncNativeBounds(extra = {}) {
    if (!isOverlay) return;
    postNative({
      type: 'state',
      expanded: popoverOpen,
      rects: computeInteractiveRects(),
      ...extra,
    });
  }

  function applySnapshot(snap) {
    if (!snap) return;
    currentSnapshot = snap;

    const effectivePetId = forcedPet || snap.profile?.activePetId || 'builtin:mochi';
    const effectiveScene = forcedScene || snap.profile?.scene || 'desk';

    terrarium.setPetsCatalog(snap.pets, withTokenUrl);
    terrarium.setActivePet(effectivePetId);
    terrarium.setScene(effectiveScene);
    terrarium.setLiveMood(snap.mood, snap.activity);

    const effectiveMood = previewMood || snap.mood || 'idle';
    const activePet = (snap.pets || []).find((p) => p.id === effectivePetId);

    petNameEl.textContent = displayPetName(activePet);
    petLevelEl.textContent = `Lv.${snap.stats?.level || 1}`;
    moodPillEl.className = `mood-pill ${effectiveMood}`;
    moodLabelEl.textContent = moodText(effectiveMood);

    xpFillEl.style.width = `${Math.round((snap.stats?.levelProgress || 0) * 100)}%`;
    xpTextEl.textContent = `${snap.stats?.xp || 0} XP`;
    affinityTextEl.textContent = `♥ ${snap.stats?.affinity ?? 50}`;

    // Show current session's subagent mini-pets in BOTH Sidecar and Floating Overlay!
    const rawCompanions = snap.companions || [];
    const companions = demoSwarmOn
      ? buildDemoCompanions()
      : (isOverlay ? rawCompanions.slice(-2) : rawCompanions);
    terrarium.syncCompanions(companions);

    // Update Multi-Session Pill & Footer Summary
    const sum = snap.sessionSummary || { total: 0, running: 0, waiting: 0, subagentsRunning: 0 };
    const dotClass = sum.waiting > 0 ? 'waiting' : (sum.running > 0 ? 'running' : 'idle');
    if (pillDotEl) pillDotEl.className = `pill-dot ${dotClass}`;
    if (hudSessDotEl) hudSessDotEl.className = `pill-dot ${dotClass}`;

    const pillParts = [];
    if (sum.waiting > 0) pillParts.push(t('pillWaiting', { n: sum.waiting }));
    else if (sum.running > 0) pillParts.push(t('pillRunning', { n: sum.running }));
    else pillParts.push(t('pillSessions', { n: sum.total || 0 }));

    if (companions.length > 0) {
      pillParts.push(t('pillSubagents', { n: companions.length }));
    }
    const summaryLabel = pillParts.join(' · ');
    if (pillTextEl) pillTextEl.textContent = summaryLabel;
    if (sessionStatEl) sessionStatEl.textContent = summaryLabel;

    // Proactive Codex-style Transition Alerts!
    const newestAlert = (snap.alerts || [])[0];
    if (!alertsBootstrapped) {
      lastSeenAlertId = newestAlert?.id || 0;
      alertsBootstrapped = true;
    } else if (newestAlert && newestAlert.id > lastSeenAlertId) {
      lastSeenAlertId = newestAlert.id;
      if (!popoverOpen) {
        unreadAlertCount++;
        if (pillBadgeEl) {
          pillBadgeEl.textContent = String(unreadAlertCount);
          pillBadgeEl.classList.remove('hidden');
        }
      }
      const animMap = { completed: 'jumping', waiting: 'waving', error: 'failed', subagent: 'waving' };
      terrarium.triggerTransient(animMap[newestAlert.kind] || 'waving', 3.2, '');
      playAlertChime(newestAlert.kind);
      showStatusAlert(newestAlert, 9000);
    }

    if (popoverOpen) {
      renderSessionPopover(snap);
    }

    // Sync drawer controls
    document.querySelectorAll('.seg-btn[data-scene]').forEach((b) => {
      b.classList.toggle('active', b.dataset.scene === effectiveScene);
    });
    chkSubagents.checked = snap.profile?.showSubagents !== false;
    if (!drawerEl.classList.contains('hidden')) {
      renderPetGrid(snap);
    }

    // Sync state + interactive hit rects to native macOS transparent overlay host
    syncNativeBounds({
      activePetId: effectivePetId,
      showSubagents: snap.profile?.showSubagents !== false,
      hasCompanions: companions.length > 0,
      pets: (snap.pets || []).map((p) => ({
        id: p.id,
        name: displayPetName(p),
        source: p.source,
      })),
    });
  }

  async function pollState() {
    try {
      const snap = await apiGet(`/api/state?conversationId=${encodeURIComponent(convId())}`);
      applySnapshot(snap);
    } catch {}
  }

  // -------------------------------------------------------------------------
  // Controls & Drawer
  // -------------------------------------------------------------------------
  function openDrawer(focusHatch = false) {
    drawerBackdropEl.classList.remove('hidden');
    drawerEl.classList.remove('hidden');
    if (currentSnapshot) renderPetGrid(currentSnapshot);
    if (focusHatch) requestAnimationFrame(() => hatchInputEl.focus());
  }

  function closeDrawer() {
    drawerBackdropEl.classList.add('hidden');
    drawerEl.classList.add('hidden');
  }

  $('btn-feed').addEventListener('click', () => terrarium.dropTreat());
  $('btn-pat').addEventListener('click', async () => {
    terrarium.triggerPat();
    showToast(t('toastPat'), 1500);
    try {
      applySnapshot(await apiPost('/api/interact', { action: 'pet', conversationId: convId() }));
    } catch {}
  });

  $('btn-scene').addEventListener('click', async () => {
    const cur = currentSnapshot?.profile?.scene || 'desk';
    const next = SCENES[(SCENES.indexOf(cur) + 1) % SCENES.length];
    try {
      applySnapshot(await apiPost('/api/interact', { action: 'set-scene', scene: next, conversationId: convId() }));
    } catch {}
  });

  $('btn-wardrobe').addEventListener('click', () => openDrawer(false));
  $('btn-quick-hatch').addEventListener('click', () => openDrawer(true));
  $('drawer-close').addEventListener('click', closeDrawer);
  drawerBackdropEl.addEventListener('click', closeDrawer);

  document.querySelectorAll('.seg-btn[data-scene]').forEach((b) => {
    b.addEventListener('click', async () => {
      try {
        applySnapshot(await apiPost('/api/interact', { action: 'set-scene', scene: b.dataset.scene, conversationId: convId() }));
      } catch {}
    });
  });

  chkSubagents.addEventListener('change', async () => {
    try {
      applySnapshot(await apiPost('/api/interact', {
        action: 'toggle-subagents',
        enabled: chkSubagents.checked,
        conversationId: convId(),
      }));
    } catch {}
  });

  btnDemoSwarm.addEventListener('click', () => {
    demoSwarmOn = !demoSwarmOn;
    btnDemoSwarm.classList.toggle('active', demoSwarmOn);
    btnDemoSwarm.textContent = demoSwarmOn ? t('demoSwarmStop') : t('demoSwarm');
    if (currentSnapshot) applySnapshot(currentSnapshot);
  });

  document.querySelectorAll('.state-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      previewMood = chip.dataset.mood || '';
      document.querySelectorAll('.state-chip').forEach((c) => c.classList.toggle('active', c === chip));
      terrarium.setOverrideMood(previewMood || null);
      if (currentSnapshot) applySnapshot(currentSnapshot);
    });
  });

  async function triggerHatch() {
    const desc = hatchInputEl.value.trim() || 'cute cyberpunk pixel shiba wearing sunglasses';
    const prompt = `Use the hatch-pet skill to hatch a new custom companion pet for Antigravity Pet: "${desc}"`;
    closeDrawer();
    if (window.sidecar?.agent?.sendMessage && convId()) {
      try {
        await window.sidecar.agent.sendMessage(prompt, convId());
        showToast(t('toastHatchSent'), 2600);
        return;
      } catch {}
    }
    try {
      await navigator.clipboard.writeText(prompt);
    } catch {}
    showToast(t('toastHatchCopied'), 2600);
  }

  $('btn-do-hatch').addEventListener('click', triggerHatch);
  hatchInputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      triggerHatch();
    }
  });

  // -------------------------------------------------------------------------
  // Native Floating Overlay Controls (Sidecar -> Overlay & Overlay -> JS Bridge)
  // -------------------------------------------------------------------------
  function updateOverlayBtn(status) {
    if (!btnOverlay || isOverlay) return;
    if (!status?.supported) {
      btnOverlay.classList.add('hidden');
      return;
    }
    btnOverlay.classList.remove('hidden');
    overlayRunning = Boolean(status.running);
    btnOverlay.classList.toggle('active', overlayRunning);
    btnOverlay.title = overlayRunning ? t('overlayActiveTitle') : t('overlayTitle');
  }

  async function refreshOverlayStatus() {
    if (isOverlay) return;
    try {
      updateOverlayBtn(await apiGet('/api/overlay/status'));
    } catch {}
  }

  if (btnOverlay) {
    btnOverlay.addEventListener('click', async () => {
      try {
        const res = await apiPost('/api/overlay/toggle', { lang: I18N.lang });
        updateOverlayBtn(res);
        showToast(res.running ? t('toastOverlayOn') : t('toastOverlayOff'), 2600);
      } catch {}
    });
  }

  if (isOverlay) {
    document.documentElement.classList.add('overlay-mode');
    document.body.style.background = 'transparent';
    terrarium.setOverlayMode(true, urlParams.get('size') || 'medium');

    window.__petOverlay = {
      setGlobalPointer(x, y) {
        const r = canvasEl.getBoundingClientRect();
        terrarium.setGlobalPointer((Number(x) || 0) - r.left, (Number(y) || 0) - r.top);
      },
      markDragged() {
        terrarium.markDragged();
      },
      setSize(size) {
        terrarium.setOverlaySize(size);
        requestAnimationFrame(() => syncNativeBounds());
      },
      togglePopover() {
        setPopoverOpen(!popoverOpen);
      },
      async pat() {
        terrarium.triggerPat();
        try {
          applySnapshot(await apiPost('/api/interact', { action: 'pet', conversationId: convId() }));
        } catch {}
      },
      feed() {
        terrarium.dropTreat();
      },
      async selectPet(petId) {
        try {
          applySnapshot(await apiPost('/api/interact', { action: 'select-pet', petId, conversationId: convId() }));
        } catch {}
      },
      async toggleSubagents(enabled) {
        try {
          applySnapshot(await apiPost('/api/interact', { action: 'toggle-subagents', enabled: Boolean(enabled), conversationId: convId() }));
        } catch {}
      },
    };
  }

  // -------------------------------------------------------------------------
  // Bootstrap
  // -------------------------------------------------------------------------
  I18N.applyDom(document);
  syncTheme();
  if (urlParams.get('demoSwarm') === '1') {
    demoSwarmOn = true;
    btnDemoSwarm.classList.add('active');
    btnDemoSwarm.textContent = t('demoSwarmStop');
  }
  if (urlParams.get('scene')) {
    terrarium.setScene(urlParams.get('scene'));
  }
  if (urlParams.get('mood')) {
    previewMood = urlParams.get('mood');
    terrarium.setOverrideMood(previewMood);
  }
  if (urlParams.get('drawer') === '1' && !isOverlay) {
    openDrawer(false);
  }
  if (urlParams.get('popover') === '1') {
    setPopoverOpen(true);
  }
  pollState();
  refreshOverlayStatus();
  // Note: Sidecar background 0x0 iframes keep document.hidden === false!
  setInterval(() => {
    if (!document.hidden) pollState();
  }, 1500);
  if (!isOverlay) {
    setInterval(() => {
      if (!document.hidden) refreshOverlayStatus();
    }, 3500);
  }
})();
