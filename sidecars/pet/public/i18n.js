/**
 * Lightweight EN / ZH i18n for Antigravity Pet.
 */
(function (scope) {
  const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
  const forced = (params.get('lang') || '').toLowerCase();
  const browserLang = (typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en').toLowerCase();
  const lang = forced === 'en' || forced === 'zh' ? forced : (browserLang.startsWith('zh') ? 'zh' : 'en');

  const DICT = {
    en: {
      appTitle: 'Antigravity Pet',
      feedBtn: 'Feed',
      feedTitle: 'Drop a treat for your pet (+XP, +Affinity)',
      patBtn: 'Pat',
      patTitle: 'Pat your pet (+Affinity)',
      sceneTitle: 'Switch backdrop scene',
      wardrobeTitle: 'Pet Wardrobe & Animation Lab',
      overlayBtn: 'Float',
      overlayTitle: 'Pop out Codex-style transparent floating pet',
      overlayActiveTitle: 'Close floating pet overlay',
      hatchBtn: 'Hatch',
      hatchTitle: 'Hatch a custom AI pet with the hatch-pet skill',
      wardrobeHeading: 'Pet Wardrobe & Lab',
      sectionPets: 'Companions',
      sectionScene: 'Backdrop Scene',
      sectionSwarm: 'Multi-Agent / Swarm',
      sectionTest: 'Preview States',
      sceneDesk: 'Cozy Desk',
      sceneGarden: 'Sakura',
      sceneNight: 'Starry',
      showSubagents: 'Show Subagent & Swarm pets',
      demoSwarm: 'Demo Swarm (3)',
      demoSwarmStop: 'Stop Demo',
      hatchInputPlaceholder: 'Describe a new pet (e.g. cyberpunk shiba in shades)...',
      hatchAction: '🥚 Hatch via Agent',
      codexHint: 'Auto-loads Codex pets from ~/.codex/pets/ and hatched pets.',
      sourceCodex: 'Codex',
      sourceHatched: 'Hatched',
      sourceCustom: 'Custom',
      sourceBuiltin: 'Built-in',
      moodIdle: 'Idle',
      moodWaiting: 'Thinking',
      moodWorking: 'Coding',
      moodReview: 'Reviewing',
      moodJumping: 'Done!',
      moodWaving: 'Hello!',
      moodFailed: 'Oops!',
      moodSleeping: 'Napping',
      btnLive: 'Live',
      clickToOpenSub: 'Click to open subagent chat',
      statTools: '{n} tools',
      statAgents: '{n} agents',
      toastPat: 'Happy purrs! +3 XP',
      toastFeed: 'Yummy treat! +8 XP',
      toastHatchSent: 'Sent hatch request to Antigravity!',
      toastHatchCopied: 'Copied hatch prompt — paste in chat to hatch!',
      toastOverlayOn: 'Floating pet popped out! Drag to move, right-click for menu.',
      toastOverlayOff: 'Floating pet closed.',
      toastJumped: 'Switched to "{title}"',
      toastBridgeHint: 'Open Pet side pane once to enable instant tab jump',
      toastReplySent: 'Reply sent to "{title}"!',
      pillRunning: '{n} Running',
      pillWaiting: '{n} Waiting',
      pillSubagents: '{n} Sub',
      pillSessions: '{n} Sessions',
      popHeader: '{run} Running · {total} Sessions',
      btnLocate: 'Jump',
      btnReply: 'Reply',
      btnSend: 'Send',
      replyPlaceholder: 'Quick reply to this session...',
      quickReplies: ['Continue', 'Looks good, go ahead', 'Run tests and verify'],
      alertDone: 'Completed',
      alertWait: 'Needs Input',
      alertErr: 'Error',
      alertSub: 'Subagent',
      statusRunning: 'Running',
      statusWaiting: 'Waiting',
      statusDone: 'Just finished',
      statusError: 'Error',
      statusIdle: 'Idle',
      soundOn: 'Alert chime ON',
      soundOff: 'Alert chime OFF',
      bubblePat: ['Hehe! ♡', 'Feels nice~', 'Ready to code!', 'Yay! ✨'],
      bubbleFeed: ['Yum!! 🍙', 'Delicious! ☕', 'Energy +100!', 'Nom nom~'],
      bubbleIdle: ['Watching your cursor~', 'Ready when you are!', 'Need a break? ☕'],
    },
    zh: {
      appTitle: 'Antigravity Pet',
      feedBtn: '投喂',
      feedTitle: '丢一个小零食给宠物（+XP，+亲密度）',
      patBtn: '摸摸',
      patTitle: '摸摸宠物（+亲密度）',
      sceneTitle: '切换背景场景',
      wardrobeTitle: '宠物图鉴与动作实验室',
      overlayBtn: '悬浮',
      overlayTitle: '弹出 Codex 同款透明悬浮桌宠（贴窗模式）',
      overlayActiveTitle: '关闭透明悬浮桌宠',
      hatchBtn: '孵宠',
      hatchTitle: '使用 hatch-pet 技能让 AI 现场孵一只专属宠物',
      wardrobeHeading: '宠物图鉴 & 实验室',
      sectionPets: '已发现宠物',
      sectionScene: '场景主题',
      sectionSwarm: '多 Agent / Swarm 联动',
      sectionTest: '动作预览',
      sceneDesk: '像素书桌',
      sceneGarden: '樱花庭院',
      sceneNight: '星空露台',
      showSubagents: '显示子 Agent 与 Swarm 伙伴',
      demoSwarm: '演示 3 只 Swarm',
      demoSwarmStop: '结束演示',
      hatchInputPlaceholder: '描述你想孵的宠物（如：戴墨镜的赛博柴犬）...',
      hatchAction: '🥚 让 Agent 现场孵宠',
      codexHint: '自动发现 ~/.codex/pets/ 下的 Codex 宠物与 AI 孵化宠物。',
      sourceCodex: 'Codex',
      sourceHatched: '已孵化',
      sourceCustom: '自定义',
      sourceBuiltin: '内置',
      moodIdle: '摸鱼中',
      moodWaiting: '思考中',
      moodWorking: '写代码中',
      moodReview: '查阅中',
      moodJumping: '完成啦!',
      moodWaving: '你好!',
      moodFailed: '报错了!',
      moodSleeping: '打盹中',
      btnLive: '实时同步',
      clickToOpenSub: '点击跳转到该子 Agent 对话',
      statTools: '{n} 次工具',
      statAgents: '{n} 个伙伴',
      toastPat: '开心蹭蹭！+3 XP',
      toastFeed: '投喂成功！+8 XP',
      toastHatchSent: '已发给 Antigravity 开始孵宠！',
      toastHatchCopied: '已复制孵宠指令，粘进对话框即可孵化！',
      toastOverlayOn: '已弹出透明悬浮宠！可拖动贴窗，右键呼出菜单',
      toastOverlayOff: '已关闭悬浮宠',
      toastJumped: '已定位到「{title}」',
      toastBridgeHint: '提示：点开一次 Pet 侧栏即可启用跨会话精准跳转',
      toastReplySent: '已向「{title}」发送回复！',
      pillRunning: '{n} 进行中',
      pillWaiting: '{n} 等回复',
      pillSubagents: '{n} 子宠',
      pillSessions: '{n} 个会话',
      popHeader: '进行中 {run} · 共 {total} 个会话',
      btnLocate: '定位',
      btnReply: '回复',
      btnSend: '发送',
      replyPlaceholder: '直接回复这个会话（回车发送）...',
      quickReplies: ['继续', '可以，按这个做', '跑一下测试验证'],
      alertDone: '已完成',
      alertWait: '等你确认',
      alertErr: '执行报错',
      alertSub: '子Agent启动',
      statusRunning: '进行中',
      statusWaiting: '等回复',
      statusDone: '刚完成',
      statusError: '报错',
      statusIdle: '空闲',
      soundOn: '状态提示音：已开启',
      soundOff: '状态提示音：已关闭',
      bubblePat: ['嘿嘿 ♡', '好舒服~', '一起写代码！', '元气满满 ✨'],
      bubbleFeed: ['真香!! 🍙', '谢谢投喂 ☕', '能量 +100！', '啊呜啊呜~'],
      bubbleIdle: ['在看你的鼠标哦~', '随时待命！', '记得喝口水 ☕'],
    },
  };

  function t(key, vars) {
    const tbl = DICT[lang] || DICT.en;
    let val = tbl[key] ?? DICT.en[key] ?? key;
    if (vars && typeof val === 'string') {
      for (const [k, v] of Object.entries(vars)) {
        val = val.replaceAll(`{${k}}`, String(v));
      }
    }
    return val;
  }

  function pick(key) {
    const arr = (DICT[lang]?.[key]) || DICT.en[key] || ['✨'];
    return arr[Math.floor(Math.random() * arr.length)];
  }

  function applyDom(doc = document) {
    doc.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    doc.querySelectorAll('[data-i18n]').forEach((el) => {
      el.textContent = t(el.dataset.i18n);
    });
    doc.querySelectorAll('[data-i18n-title]').forEach((el) => {
      el.title = t(el.dataset.i18nTitle);
    });
    doc.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      el.placeholder = t(el.dataset.i18nPlaceholder);
    });
  }

  scope.PetI18n = { lang, t, pick, applyDom };
})(typeof globalThis !== 'undefined' ? globalThis : window);
