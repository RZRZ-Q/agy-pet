/**
 * Antigravity Pet Frontend Controller
 * Codex-style stacked & expandable floating banner deck, 3-action pill dock,
 * Sidecar SSE jump bridge, inline quick reply, live pet thumbnails, and Appearance drawer.
 */
(() => {
  const I18N = window.PetI18n;
  const t = I18N.t;
  const $ = (id) => document.getElementById(id);

  const ICONS = {
    bell: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"></path><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"></path></svg>',
    bellOff: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M8.7 3A6 6 0 0 1 18 8a21.3 21.3 0 0 0 .6 5"></path><path d="M17 17H3s3-2 3-9a4.67 4.67 0 0 1 .3-1.7"></path><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"></path><line x1="2" y1="2" x2="22" y2="22"></line></svg>',
    checkSm: '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"></path></svg>',
    reply: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>',
    jump: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7"></path><path d="M7 7h10v10"></path></svg>',
    close: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"></path><path d="m6 6 12 12"></path></svg>',
    sendUp: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m12 19V5"></path><path d="m5 12 7-7 7 7"></path></svg>',
  };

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

  const bannerStackEl = $('banner-stack');
  const stackBarEl = $('stack-bar');
  const stackSummaryEl = $('stack-summary');
  const bannerListEl = $('banner-list');
  const btnSoundEl = $('btn-sound');
  const btnStackCloseEl = $('btn-stack-close');

  const codexDockEl = $('codex-dock');
  const dockReplyEl = $('dock-reply');
  const dockActivityEl = $('dock-activity');
  const dockDotEl = $('dock-dot');
  const dockExpandEl = $('dock-expand');

  const drawerBackdropEl = $('drawer-backdrop');
  const drawerEl = $('wardrobe-drawer');
  const petGridEl = $('pet-grid');
  const chkSubagents = $('chk-subagents');
  const btnDemoSwarm = $('btn-demo-swarm');
  const btnOverlay = $('btn-overlay');
  const hatchInputEl = $('hatch-input');
  const toastEl = $('toast');

  const SCENES = ['minimal', 'desk', 'garden', 'night'];
  const forcedScene = urlParams.get('scene') || '';
  const forcedPet = urlParams.get('pet') || '';

  let currentSnapshot = null;
  let demoSwarmOn = false;
  let previewMood = '';
  let overlayRunning = false;
  let stackExpanded = false;
  let bannerSnoozed = false;
  let openReplySessionId = '';
  let highlightedSubId = '';
  let lastSeenAlertId = 0;
  let alertsBootstrapped = false;
  let unreadAlertKind = '';
  let activeAlert = null;
  let alertHideTimer = null;
  let toastTimer = null;
  let renderedPetIdsKey = '';
  let lastBannerRenderSig = '';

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

  // Gentle 2-note Web Audio chime for proactive status alerts (when enabled)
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
        gain.gain.exponentialRampToValueAtTime(0.055, ctx.currentTime + i * 0.09 + 0.02);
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
  // Theme Sync (Sidecar CSS vars + live macOS Dark/Light appearance)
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
    terrarium.setTheme(!isLightTheme, !isOverlay && lum !== null ? bgRaw : '');
  }

  window.addEventListener('message', (e) => {
    if (e.data?.type === 'theme-change') requestAnimationFrame(syncTheme);
  });

  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    if (mq.addEventListener) mq.addEventListener('change', syncTheme);
  }

  // -------------------------------------------------------------------------
  // Cross-Session / Subagent Jump & Quick Reply
  // -------------------------------------------------------------------------
  async function focusConversation(targetId, parentId = '', labelTitle = '') {
    if (!targetId || targetId.startsWith('demo-')) return;

    if (isSidecarIframe && window.sidecar?.ui?.toggleConversation) {
      window.sidecar.ui.toggleConversation(targetId);
      if (labelTitle) showToast(t('toastJumped', { title: labelTitle.slice(0, 18) }), 1600);
      return;
    }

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
  // Sidecar Host SSE Listener (<5ms jump from Floating Overlay)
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
    onSpriteLoaded(petId) {
      const thumb = petGridEl?.querySelector(`canvas.pet-thumb[data-pet-id="${CSS.escape(petId)}"]`);
      const meta = (currentSnapshot?.pets || []).find((p) => p.id === petId);
      if (thumb && meta) {
        terrarium.renderPetThumbnail(thumb, meta);
      }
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
        focusConversation(sub.conversationId, sub.parentConversationId || '', sub.role);
        if (isOverlay && !stackExpanded && sub.lastText) {
          promoteAlertBanner({
            kind: 'subagent',
            conversationId: sub.conversationId,
            parentConversationId: sub.parentConversationId || '',
            title: sub.role,
            text: sub.activity || sub.lastText,
          }, 6000);
        } else if (stackExpanded && currentSnapshot) {
          renderBannerDeck(currentSnapshot, { force: true });
        }
      } else {
        showToast(`${sub.role} · ${sub.activity || moodText(sub.mood)}`, 1800);
      }
    },
  });

  new ResizeObserver(() => terrarium.resize()).observe(canvasEl.parentElement);

  canvasEl.addEventListener('pointermove', () => {
    const sub = terrarium.hoveredCompanion;
    if (sub) {
      hoverHintEl.textContent = sub.conversationId.startsWith('demo-')
        ? `${sub.role} · ${moodText(sub.mood)}`
        : `${sub.role} · ${t('clickToOpenSub')}`;
      hoverHintEl.classList.remove('hidden');
    } else {
      hoverHintEl.classList.add('hidden');
    }
  });
  canvasEl.addEventListener('pointerleave', () => hoverHintEl.classList.add('hidden'));

  // -------------------------------------------------------------------------
  // Codex-Style Stacked & Expandable Floating Banner Deck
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

  function statusSubtitle(sess) {
    const statusLabelMap = {
      running: t('statusRunning'),
      waiting: t('statusWaiting'),
      completed: t('statusDone'),
      error: t('statusError'),
      idle: t('statusIdle'),
    };
    if (sess.activity) return sess.activity;
    return statusLabelMap[sess.status] || t('statusIdle');
  }

  function promoteAlertBanner(alert, durationMs = 11000) {
    if (!alert) return;
    activeAlert = alert;
    bannerSnoozed = false;
    clearTimeout(alertHideTimer);
    alertHideTimer = setTimeout(() => {
      activeAlert = null;
      if (currentSnapshot) renderBannerDeck(currentSnapshot, { force: true });
      syncNativeBounds();
    }, durationMs);
    if (currentSnapshot) renderBannerDeck(currentSnapshot, { force: true });
    syncNativeBounds();
  }

  function buildBannerItems(snap) {
    const sessions = Array.isArray(snap?.sessions) ? snap.sessions : [];
    const items = [];
    const seen = new Set();

    // 1. Fresh proactive alert promotes to front of stack
    if (activeAlert) {
      const prefixMap = {
        completed: t('alertDone'),
        waiting: t('alertWait'),
        error: t('alertErr'),
        subagent: t('alertSub'),
      };
      const matchSess = sessions.find((s) => s.id === (activeAlert.parentConversationId || activeAlert.conversationId));
      const targetId = activeAlert.conversationId || matchSess?.id || '';
      const subText = activeAlert.text || prefixMap[activeAlert.kind] || '';
      items.push({
        id: matchSess?.id || targetId,
        jumpId: targetId,
        parentId: activeAlert.parentConversationId || '',
        projectId: matchSess?.projectId || '',
        title: activeAlert.title || matchSess?.title || targetId,
        subtitle: prefixMap[activeAlert.kind] && subText && !subText.startsWith(prefixMap[activeAlert.kind])
          ? `${prefixMap[activeAlert.kind]} · ${subText}`
          : (subText || prefixMap[activeAlert.kind] || ''),
        status: activeAlert.kind || 'completed',
        updatedAt: Date.now(),
        subagents: matchSess?.subagents || [],
        isAlert: true,
        isFocused: Boolean(matchSess?.isFocused),
      });
      if (matchSess?.id) seen.add(matchSess.id);
      if (targetId) seen.add(targetId);
    }

    // 2. Sessions ordered by live priority from backend
    for (const sess of sessions) {
      if (seen.has(sess.id)) continue;
      seen.add(sess.id);
      items.push({
        id: sess.id,
        jumpId: sess.id,
        parentId: '',
        projectId: sess.projectId || '',
        title: sess.title || sess.id,
        subtitle: statusSubtitle(sess),
        status: sess.status || 'idle',
        updatedAt: sess.updatedAt || 0,
        subagents: sess.subagents || [],
        isAlert: false,
        isFocused: Boolean(sess.isFocused),
      });
    }

    return items;
  }

  function setStackExpanded(next, { focusReplyForId = '' } = {}) {
    stackExpanded = Boolean(next);
    if (stackExpanded) {
      bannerSnoozed = false;
      unreadAlertKind = '';
      dockDotEl?.classList.add('hidden');
      if (focusReplyForId) {
        openReplySessionId = focusReplyForId;
      }
    } else {
      openReplySessionId = '';
      postNative({ type: 'focusInput', active: false });
    }

    document.documentElement.classList.toggle('popover-open', stackExpanded);
    bannerStackEl.classList.toggle('expanded', stackExpanded);
    dockExpandEl?.setAttribute('aria-expanded', stackExpanded ? 'true' : 'false');
    if (dockExpandEl) {
      dockExpandEl.title = stackExpanded ? t('dockCollapseTitle') : t('dockExpandTitle');
    }
    hudSessBtnEl?.setAttribute('aria-expanded', stackExpanded ? 'true' : 'false');

    if (currentSnapshot) {
      renderBannerDeck(currentSnapshot, { force: true });
    }

    if (stackExpanded && focusReplyForId) {
      requestAnimationFrame(() => {
        const inp = bannerListEl.querySelector('.reply-input');
        if (inp) {
          postNative({ type: 'focusInput', active: true });
          inp.focus();
        }
      });
    }

    postNative({ type: 'setExpanded', expanded: stackExpanded });
    requestAnimationFrame(() => {
      terrarium.resize();
      syncNativeBounds();
    });
  }

  function renderBannerDeck(snap, { force = false } = {}) {
    if (!bannerStackEl || !bannerListEl) return;

    // Preserve active typing / Chinese IME composition inside quick-reply input
    if (!force && document.activeElement && document.activeElement.classList.contains('reply-input')) {
      return;
    }

    const items = buildBannerItems(snap);
    const shouldShow = stackExpanded || (isOverlay ? (!bannerSnoozed && items.length > 0) : Boolean(activeAlert));

    bannerStackEl.classList.toggle('hidden', !shouldShow);
    bannerStackEl.classList.toggle('expanded', stackExpanded);
    stackBarEl.classList.toggle('hidden', !stackExpanded);

    // Suppress redundant Canvas activity bubble whenever the Codex floating banner is visible
    terrarium.setSuppressActivityBubble(shouldShow);

    if (!shouldShow) {
      lastBannerRenderSig = '';
      return;
    }

    // Update whisper-quiet floating header bar when expanded
    const sum = snap.sessionSummary || { running: 0, total: 0 };
    stackSummaryEl.textContent = t('popHeader', { run: sum.running || 0, total: sum.total || 0 });
    const soundOn = Boolean(snap.profile?.soundEnabled);
    btnSoundEl.innerHTML = soundOn ? ICONS.bell : ICONS.bellOff;
    btnSoundEl.classList.toggle('active', soundOn);
    btnSoundEl.title = soundOn ? t('soundOn') : t('soundOff');

    // Avoid redundant DOM churn on 1.5s poll so CSS hover/animations stay buttery smooth
    const renderSig = JSON.stringify({
      exp: stackExpanded,
      reply: openReplySessionId,
      hi: highlightedSubId,
      items: (stackExpanded ? items : items.slice(0, 3)).map((it) => [
        it.id, it.title, it.subtitle, it.status, it.isAlert, it.subagents?.length || 0,
      ]),
    });
    if (!force && renderSig === lastBannerRenderSig) {
      return;
    }
    lastBannerRenderSig = renderSig;

    bannerListEl.innerHTML = '';
    bannerListEl.classList.remove('has-depth-2', 'has-depth-3');

    if (items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'banner-empty';
      empty.textContent = t('popEmpty');
      bannerListEl.appendChild(empty);
      return;
    }

    const visibleItems = stackExpanded ? items.slice(0, 8) : items.slice(0, 3);
    if (!stackExpanded) {
      if (visibleItems.length === 2) bannerListEl.classList.add('has-depth-2');
      else if (visibleItems.length >= 3) bannerListEl.classList.add('has-depth-3');
    }

    visibleItems.forEach((item, index) => {
      const card = document.createElement('div');
      card.className = `banner-card${openReplySessionId === item.id ? ' reply-open' : ''}`;
      if (!stackExpanded) {
        card.dataset.depth = String(index);
      } else {
        card.style.setProperty('--idx', String(index));
      }

      // Clicking banner body:
      // - Stacked with >1 items: smoothly expands the full stack!
      // - Stacked single item OR Expanded card: jumps straight to that session!
      card.addEventListener('click', () => {
        if (!stackExpanded && items.length > 1) {
          setStackExpanded(true);
        } else {
          focusConversation(item.jumpId, item.parentId, item.title);
        }
      });

      const head = document.createElement('div');
      head.className = 'banner-head';

      const showDot = stackExpanded || item.status === 'running' || item.status === 'waiting' || item.status === 'error' || item.isAlert;
      if (showDot) {
        card.classList.add('has-dot');
        const dot = document.createElement('span');
        dot.className = `pill-dot ${item.status || 'idle'}`;
        head.appendChild(dot);
      }

      const title = document.createElement('div');
      title.className = 'banner-title';
      title.textContent = item.title;
      title.title = item.title;
      head.appendChild(title);

      // Collapsed stack depth counter (+N) on front card when multiple sessions are stacked
      if (!stackExpanded && index === 0 && items.length > 1) {
        const more = document.createElement('span');
        more.className = 'banner-stack-count';
        more.textContent = t('stackMore', { n: items.length - 1 });
        head.appendChild(more);
      }

      if (stackExpanded && item.updatedAt) {
        const age = document.createElement('span');
        age.className = 'banner-age';
        age.textContent = formatAge(item.updatedAt);
        head.appendChild(age);
      }

      // Inline hover actions (Reply + Open, plus Hide on collapsed front card)
      if (stackExpanded || index === 0) {
        const actions = document.createElement('div');
        actions.className = 'banner-actions';

        const replyBtn = document.createElement('button');
        replyBtn.type = 'button';
        replyBtn.className = `banner-act-btn${openReplySessionId === item.id ? ' active' : ''}`;
        replyBtn.title = t('btnReply');
        replyBtn.setAttribute('aria-label', t('btnReply'));
        replyBtn.innerHTML = ICONS.reply;
        replyBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (!stackExpanded) {
            setStackExpanded(true, { focusReplyForId: item.id });
            return;
          }
          openReplySessionId = openReplySessionId === item.id ? '' : item.id;
          renderBannerDeck(snap, { force: true });
          if (openReplySessionId === item.id) {
            requestAnimationFrame(() => {
              const inp = bannerListEl.querySelector('.reply-input');
              if (inp) {
                postNative({ type: 'focusInput', active: true });
                inp.focus();
              }
            });
          } else {
            postNative({ type: 'focusInput', active: false });
          }
        });

        const jumpBtn = document.createElement('button');
        jumpBtn.type = 'button';
        jumpBtn.className = 'banner-act-btn';
        jumpBtn.title = t('btnLocate');
        jumpBtn.setAttribute('aria-label', t('btnLocate'));
        jumpBtn.innerHTML = ICONS.jump;
        jumpBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          focusConversation(item.jumpId, item.parentId, item.title);
        });

        actions.append(replyBtn, jumpBtn);

        if (!stackExpanded) {
          const hideBtn = document.createElement('button');
          hideBtn.type = 'button';
          hideBtn.className = 'banner-act-btn';
          hideBtn.title = t('dismissBanner');
          hideBtn.setAttribute('aria-label', t('dismissBanner'));
          hideBtn.innerHTML = ICONS.close;
          hideBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            activeAlert = null;
            bannerSnoozed = true;
            renderBannerDeck(snap, { force: true });
            syncNativeBounds();
          });
          actions.appendChild(hideBtn);
        }

        head.appendChild(actions);
      }

      card.appendChild(head);

      // Line 2: Calm Codex activity / status subtitle
      if (item.subtitle) {
        const sub = document.createElement('div');
        sub.className = 'banner-subtitle';
        sub.textContent = item.subtitle;
        card.appendChild(sub);
      }

      // Expanded card extras: Nested Subagent / Swarm tree
      if (stackExpanded && Array.isArray(item.subagents) && item.subagents.length > 0) {
        const tree = document.createElement('div');
        tree.className = 'sub-tree';
        for (const sub of item.subagents.slice(-4)) {
          const srow = document.createElement('div');
          srow.className = `sub-row${sub.conversationId === highlightedSubId ? ' highlight' : ''}`;
          srow.title = sub.lastText || sub.activity || t('clickToOpenSub');
          srow.addEventListener('click', (ev) => {
            ev.stopPropagation();
            focusConversation(sub.conversationId, item.id, sub.role);
          });

          const sdot = document.createElement('span');
          sdot.className = `pill-dot ${sub.active ? 'running' : 'idle'}`;

          const srole = document.createElement('span');
          srole.className = 'sub-role';
          srole.textContent = sub.role;

          const ssep = document.createElement('span');
          ssep.className = 'sub-sep';
          ssep.textContent = '·';

          const sinfo = document.createElement('span');
          sinfo.className = 'sub-info';
          sinfo.textContent = sub.activity || sub.lastText || moodText(sub.mood);

          const sjump = document.createElement('span');
          sjump.className = 'sub-jump-icon';
          sjump.innerHTML = ICONS.jump;

          srow.append(sdot, srole, ssep, sinfo, sjump);
          tree.appendChild(srow);
        }
        card.appendChild(tree);
      }

      // Expanded card extras: Codex Inline Pill Quick-Reply Composer
      if (stackExpanded && openReplySessionId === item.id) {
        const rbox = document.createElement('div');
        rbox.className = 'reply-box';
        rbox.addEventListener('click', (ev) => ev.stopPropagation());

        const composer = document.createElement('div');
        composer.className = 'reply-composer';

        const inp = document.createElement('input');
        inp.type = 'text';
        inp.className = 'reply-input';
        inp.placeholder = t('replyPlaceholder');
        inp.addEventListener('focus', () => postNative({ type: 'focusInput', active: true }));
        inp.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter' && !ev.isComposing) {
            ev.preventDefault();
            sendQuickReply(item, inp.value);
          } else if (ev.key === 'Escape') {
            ev.stopPropagation();
            openReplySessionId = '';
            postNative({ type: 'focusInput', active: false });
            renderBannerDeck(snap, { force: true });
          }
        });

        const sendB = document.createElement('button');
        sendB.type = 'button';
        sendB.className = 'reply-send';
        sendB.title = t('btnSend');
        sendB.setAttribute('aria-label', t('btnSend'));
        sendB.innerHTML = ICONS.sendUp;
        sendB.addEventListener('click', () => sendQuickReply(item, inp.value));

        composer.append(inp, sendB);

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
          chip.addEventListener('click', () => sendQuickReply(item, phrase));
          chips.appendChild(chip);
        }

        rbox.append(composer, chips);
        card.appendChild(rbox);
      }

      bannerListEl.appendChild(card);
    });
  }

  // Codex 3-Action Dock & Header Actions
  dockReplyEl?.addEventListener('click', () => {
    const items = buildBannerItems(currentSnapshot);
    const target = items.find((i) => i.status === 'waiting') || items[0];
    if (target) {
      setStackExpanded(true, { focusReplyForId: target.id });
    } else {
      setStackExpanded(true);
    }
  });

  dockActivityEl?.addEventListener('click', () => {
    const items = buildBannerItems(currentSnapshot);
    const target = items[0];
    if (target) {
      unreadAlertKind = '';
      dockDotEl?.classList.add('hidden');
      focusConversation(target.jumpId, target.parentId, target.title);
    } else {
      setStackExpanded(!stackExpanded);
    }
  });

  dockExpandEl?.addEventListener('click', () => setStackExpanded(!stackExpanded));
  hudSessBtnEl?.addEventListener('click', () => setStackExpanded(!stackExpanded));
  btnStackCloseEl?.addEventListener('click', () => setStackExpanded(false));
  bannerStackEl?.addEventListener('click', (ev) => {
    if (!isOverlay && stackExpanded && ev.target === bannerStackEl) {
      setStackExpanded(false);
    }
  });

  btnSoundEl?.addEventListener('click', async () => {
    const next = !currentSnapshot?.profile?.soundEnabled;
    try {
      applySnapshot(await apiPost('/api/interact', { action: 'toggle-sound', enabled: next, conversationId: convId() }));
      showToast(next ? t('soundOn') : t('soundOff'), 1500);
    } catch {}
  });

  // -------------------------------------------------------------------------
  // UI Rendering from Snapshot + Live Pet Thumbnails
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
    const pets = snap.pets || [];
    const activeId = forcedPet || snap.profile?.activePetId;
    const nextKey = pets.map((p) => p.id).join('|');

    if (nextKey === renderedPetIdsKey && petGridEl.children.length === pets.length) {
      petGridEl.querySelectorAll('.pet-card').forEach((card) => {
        card.classList.toggle('active', card.dataset.petId === activeId);
      });
      return;
    }

    renderedPetIdsKey = nextKey;
    petGridEl.innerHTML = '';

    for (const pet of pets) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.petId = pet.id;
      btn.className = `pet-card${pet.id === activeId ? ' active' : ''}`;

      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'pet-thumb-wrap';

      const thumbCanvas = document.createElement('canvas');
      thumbCanvas.className = 'pet-thumb';
      thumbCanvas.dataset.petId = pet.id;
      terrarium.renderPetThumbnail(thumbCanvas, pet);

      const check = document.createElement('span');
      check.className = 'pet-active-check';
      check.innerHTML = ICONS.checkSm;

      thumbWrap.append(thumbCanvas, check);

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
      btn.append(thumbWrap, meta);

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
        y: Math.round(cRect.top + cRect.height * 0.36),
        w: Math.round(window.innerWidth - 12),
        h: Math.round(cRect.height * 0.62),
      });
    }
    for (const el of [codexDockEl, stackBarEl, bannerListEl]) {
      if (el && !el.classList.contains('hidden') && !bannerStackEl.classList.contains('hidden') || el === codexDockEl) {
        if (!el || el.classList.contains('hidden')) continue;
        const r = el.getBoundingClientRect();
        if (r.width > 4 && r.height > 4) {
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
      expanded: stackExpanded,
      rects: computeInteractiveRects(),
      ...extra,
    });
  }

  function applySnapshot(snap) {
    if (!snap) return;
    currentSnapshot = snap;

    const effectivePetId = forcedPet || snap.profile?.activePetId || 'builtin:mochi';
    const effectiveScene = forcedScene || snap.profile?.scene || 'minimal';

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
    affinityTextEl.textContent = String(snap.stats?.affinity ?? 50);

    const rawCompanions = snap.companions || [];
    const companions = demoSwarmOn
      ? buildDemoCompanions()
      : (isOverlay ? rawCompanions.slice(-2) : rawCompanions);
    terrarium.syncCompanions(companions);

    // Update Dock Waveform & Sidecar Footer Summary
    const sum = snap.sessionSummary || { total: 0, running: 0, waiting: 0, subagentsRunning: 0 };
    const dotClass = sum.waiting > 0 ? 'waiting' : (sum.running > 0 ? 'running' : 'idle');
    if (hudSessDotEl) hudSessDotEl.className = `pill-dot ${dotClass}`;

    const pillParts = [];
    if (sum.waiting > 0) pillParts.push(t('pillWaiting', { n: sum.waiting }));
    else if (sum.running > 0) pillParts.push(t('pillRunning', { n: sum.running }));
    else if ((sum.total || 0) > 0) pillParts.push(t('pillSessions', { n: sum.total }));
    else pillParts.push(t('pillEmpty'));

    if (companions.length > 0) {
      pillParts.push(t('pillSubagents', { n: companions.length }));
    }
    const summaryLabel = pillParts.join(' · ');
    if (sessionStatEl) sessionStatEl.textContent = summaryLabel;

    if (dockActivityEl) {
      dockActivityEl.className = `dock-btn dock-activity ${dotClass}`;
      dockActivityEl.title = `${t('dockJumpTitle')} (${summaryLabel})`;
    }

    // Wake banner automatically if a session starts running or needs input
    if (bannerSnoozed && (sum.running > 0 || sum.waiting > 0)) {
      bannerSnoozed = false;
    }

    // Proactive Transition Alerts -> Promote right onto top of Codex Banner Stack!
    const newestAlert = (snap.alerts || [])[0];
    if (!alertsBootstrapped) {
      lastSeenAlertId = newestAlert?.id || 0;
      alertsBootstrapped = true;
    } else if (newestAlert && newestAlert.id > lastSeenAlertId) {
      lastSeenAlertId = newestAlert.id;
      if (!stackExpanded) {
        unreadAlertKind = newestAlert.kind || 'completed';
        if (dockDotEl) {
          dockDotEl.className = `dock-badge-dot ${unreadAlertKind}`;
          dockDotEl.classList.remove('hidden');
        }
      }
      const animMap = { completed: 'jumping', waiting: 'waving', error: 'failed', subagent: 'waving' };
      terrarium.triggerTransient(animMap[newestAlert.kind] || 'waving', 3.2, '');
      playAlertChime(newestAlert.kind);
      promoteAlertBanner(newestAlert, 11000);
    }

    renderBannerDeck(snap);

    // Sync drawer controls
    document.querySelectorAll('.seg-btn[data-scene]').forEach((b) => {
      b.classList.toggle('active', b.dataset.scene === effectiveScene);
    });
    chkSubagents.checked = snap.profile?.showSubagents !== false;
    if (!drawerEl.classList.contains('hidden')) {
      renderPetGrid(snap);
    }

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
  // Controls, Keyboard Ergonomics & Drawer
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

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!drawerEl.classList.contains('hidden')) {
      closeDrawer();
    } else if (stackExpanded) {
      setStackExpanded(false);
    }
  });

  $('btn-feed').addEventListener('click', () => terrarium.dropTreat());
  $('btn-pat').addEventListener('click', async () => {
    terrarium.triggerPat();
    showToast(t('toastPat'), 1500);
    try {
      applySnapshot(await apiPost('/api/interact', { action: 'pet', conversationId: convId() }));
    } catch {}
  });

  $('btn-scene').addEventListener('click', async () => {
    const cur = currentSnapshot?.profile?.scene || 'minimal';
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
    if (e.key === 'Enter' && !e.isComposing) {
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
    const initialSize = urlParams.get('size') || 'medium';
    document.documentElement.classList.add('overlay-mode');
    document.documentElement.dataset.overlaySize = initialSize;
    document.body.style.background = 'transparent';
    terrarium.setOverlayMode(true, initialSize);

    window.__petOverlay = {
      setGlobalPointer(x, y) {
        const r = canvasEl.getBoundingClientRect();
        terrarium.setGlobalPointer((Number(x) || 0) - r.left, (Number(y) || 0) - r.top);
      },
      markDragged() {
        terrarium.markDragged();
      },
      setSize(size) {
        document.documentElement.dataset.overlaySize = size;
        terrarium.setOverlaySize(size);
        requestAnimationFrame(() => {
          terrarium.resize();
          syncNativeBounds();
        });
      },
      togglePopover() {
        setStackExpanded(!stackExpanded);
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
    setStackExpanded(true);
  }
  pollState();
  refreshOverlayStatus();
  // Note: Sidecar background 0x0 iframes keep document.hidden === false
  setInterval(() => {
    if (!document.hidden) pollState();
  }, 1500);
  if (!isOverlay) {
    setInterval(() => {
      if (!document.hidden) refreshOverlayStatus();
    }, 3500);
  }
})();
