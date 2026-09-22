// content.js — автодетект плеера + режим «указать элемент»
(() => {
  'use strict';
  console.log('[AllPlay Hider] content.js loaded');

  // ---------- словарь известных плееров ----------
  const KNOWN_PLAYERS = [
    {
      key: 'allplay',
      selectors: [
        'div.allplay__controls',
        'button.allplay__skip.allplay__skip--intro',
        'button.allplay__skip.allplay__skip--credits',
        'button.allplay__control.allplay__control--overlaid',
        'button.allplay__control[data-allplay="play"]',
      ],
    },
    {
      key: 'vkvideo',
      selectors: ['div[class*="video-embed--video-controls__videoControls"]'],
    },
    {
      key: 'videojs',
      selectors: ['.vjs-control-bar', '.vjs-big-play-button'],
    },
    {
      key: 'jwplayer',
      selectors: ['.jw-controlbar', '.jw-controls', '.jw-display-icon-container'],
    },
    {
      key: 'youtube',
      selectors: [
        '.ytp-chrome-bottom',
        '.ytp-gradient-bottom',
        '.ytp-chrome-top',
        '.ytp-gradient-top',
        '.ytp-big-play-button',
      ],
    },
    {
      key: 'vimeo',
      selectors: ['.vp-controls-wrap', '.vp-controls', '.vp-play-control'],
    },
    {
      key: 'kaltura',
      selectors: ['.kaltura-player .controls'],
    },
  ];

  const PLAYER_HINT_RE = /(player|playe|video|embed|media|stream)/i;
  const CONTROL_HINT_RE = /(play|pause|volume|seek|timeline|progress|control|scrubber|skip|replay|fullscreen)/i;

  const HOST_RULES_KEY = 'aphRulesByHost';
  const MIN_VIDEO = 80;

  // ---------- состояние ----------
  let styleEl = null;
  let enabled = false;
  let activeSelectors = new Set();
  let appliedVideos = new Set();
  let hostRules = new Map(); // host -> { paused: bool, rules: [selector] }
  const rootHost = location.hostname;
  let pickState = null;

  // ---------- storage ----------
  const loadSync = () =>
    new Promise((res) => chrome.storage.sync.get(['enabled'], (r) => res(!!r.enabled)));

  const loadLocal = () =>
    new Promise((res) =>
      chrome.storage.local.get([HOST_RULES_KEY], (r) => {
        hostRules = new Map(Object.entries(r[HOST_RULES_KEY] || {}));
        res();
      })
    );

  const persistHostRules = () =>
    new Promise((res) =>
      chrome.storage.local.set({ [HOST_RULES_KEY]: Object.fromEntries(hostRules) }, res)
    );

  // ---------- применение ----------
  function applyVideoControls(on) {
    document.querySelectorAll('video').forEach((v) => {
      if (on) {
        if (v.__aphPrevControls === undefined) v.__aphPrevControls = v.hasAttribute('controls');
        v.controls = false;
      } else {
        if (v.__aphPrevControls !== undefined) v.controls = v.__aphPrevControls;
        v.__aphPrevControls = undefined;
        appliedVideos.delete(v);
      }
    });
  }

  function ensureStyle() {
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = '__aphStyle';
      styleEl.setAttribute('type', 'text/css');
      const host = document.head || document.documentElement;
      if (host) host.appendChild(styleEl);
      else styleEl = null;
    }
  }

  function syncStyle() {
    ensureStyle();
    const rec = hostRules.get(rootHost);
    const hostPaused = enabled && rec && rec.paused;
    const sel = new Set(hostPaused ? [] : activeSelectors);
    if (enabled && rec && !rec.paused) rec.rules.forEach((s) => sel.add(s));
    if (!hostPaused && enabled) sel.add('[data-aph-hide]');
    styleEl.textContent = enabled && !hostPaused
      ? [...sel].map((s) => `${s}{display:none !important}`).join('\n')
      : '';
    if (styleEl.textContent) applyVideoControls(true);
    else applyVideoControls(false);
  }

  // ---------- геометрия / интерактив ----------
  const hasRange = (el) => !!el.querySelector('input[type=range]');
  const hasInteractive = (el) =>
    !!el.querySelector('button, input[type=range], input[type=button], [role=slider], [role=button], select') ||
    ['BUTTON', 'SELECT', 'INPUT'].includes(el.tagName);

  function overlapRatio(a, b) {
    const w = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
    return b.width ? w / b.width : 0;
  }

  function* descendants(root, maxDepth) {
    const walk = function* (node, depth) {
      for (const child of node.children) {
        yield child;
        if (depth < maxDepth) yield* walk(child, depth + 1);
      }
    };
    yield* walk(root, 0);
  }

  function isWideBar(el, vRect, rRect) {
    const r = el.getBoundingClientRect();
    if (r.width < 10 || r.height < 8) return false;
    const rw = overlapRatio(r, vRect);
    const overlapV = r.top < vRect.bottom && r.bottom > vRect.top;
    if (!overlapV || rw < 0.5) return false;
    const maxH = Math.max(vRect.height, rRect.height) * 0.55;
    if (r.height > maxH) return false;
    return true;
  }

  // ---------- корень плеера ----------
  // Ищем САМЫЙ БЛИЖНИЙ контейнер, внутри которого уже есть «активная» панель
  // управления видео. Такой подход не даёт поднять корень до огромного раздела
  // страницы (комментарии/сайдбар) и не тратит ресурсы на сканирование всего дерева.
  function findPlayerRoot(video, vRect) {
    const hasHint = (el) =>
      el !== document.body &&
      typeof el.className === 'string' &&
      PLAYER_HINT_RE.test(el.className);

    // ограниченный поиск панели (дети + внуки контейнера)
    const hasBar = (node) => {
      const rNode = node.getBoundingClientRect();
      for (const el of descendants(node, 3)) {
        if (el === video) continue;
        if (!isWideBar(el, vRect, rNode)) continue;
        const name = `${el.className || ''} ${el.getAttribute('aria-label') || ''}`.toLowerCase();
        if (hasInteractive(el) || CONTROL_HINT_RE.test(name)) return true;
      }
      return false;
    };

    // шаг 1: ближайший предок с классовым хинтом плеера + панелью внутри
    let node = video.parentElement;
    for (let i = 0; i < 6 && node; i++) {
      if (hasHint(node) && hasBar(node)) return node;
      node = node.parentElement;
    }
    // шаг 2: ближайший предок, который уже содержит активную панель
    node = video.parentElement;
    for (let i = 0; i < 6 && node; i++) {
      if (node !== document.body) {
        const r = node.getBoundingClientRect();
        if (r.width >= vRect.width * 0.6 && r.height >= vRect.height * 0.6 && hasBar(node)) {
          return node;
        }
      }
      node = node.parentElement;
    }
    return video.parentElement;
  }

  // ---------- универсальный детект ----------
  function detectGeneric(video, vRect) {
    const root = findPlayerRoot(video, vRect);
    if (!root) return;
    const rRect = root.getBoundingClientRect();
    const found = [];

    for (const el of descendants(root, 4)) {
      if (el === video) continue;
      const r = el.getBoundingClientRect();
      if (!isWideBar(el, vRect, rRect)) continue;
      const name = `${el.className || ''} ${el.getAttribute('aria-label') || ''}`.toLowerCase();
      const hint = CONTROL_HINT_RE.test(name);
      if (!hasInteractive(el) && !hint) continue;
      if (!hint && !hasRange(el)) continue;
      found.push(el);
    }

    let bottomBars = 0;
    for (const el of found) {
      const r = el.getBoundingClientRect();
      if (rRect.bottom - r.bottom <= 90) {
        bottomBars++;
        addSelectorFor(el);
      }
    }

    // градиенты/тулбары сверху
    for (const el of found.filter((x) => (x.getBoundingClientRect().top - rRect.top) <= 48)) {
      addSelectorFor(el);
    }

    // центральный big-play оверлей (только если снизу ничего не нашли)
    if (bottomBars === 0) {
      const vcx = vRect.left + vRect.width / 2;
      const vcy = vRect.top + vRect.height / 2;
      for (const el of descendants(root, 3)) {
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        const name = `${el.className || ''} ${el.getAttribute('aria-label') || ''}`.toLowerCase();
        const hint = CONTROL_HINT_RE.test(name);
        if (!hint && !hasRange(el)) continue;
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        if (
          Math.abs(cx - vcx) < vRect.width * 0.4 &&
          Math.abs(cy - vcy) < vRect.height * 0.4 &&
          (hasInteractive(el) || ['BUTTON'].includes(el.tagName))
        ) {
          addSelectorFor(el);
        }
      }
    }
  }

  function addSelectorFor(el) {
    const sel = window.selectorsFor(el);
    if (sel) activeSelectors.add(sel);
  }

  // ---------- PlayerJS (playerjs.io) ----------
  // Интерфейс построен на кастомных <pjsdiv> без классов/атрибутов. Ищем
  // абсолютно позиционированные «полосы» у нижнего края контейнера и
  // центральный big-play оверлей — это и есть панель управления.
  // ---------- PlayerJS (playerjs.io) ----------
  // Интерфейс построен на кастомных <pjsdiv> без классов, и плеер часто
  // перестраивает DOM — позиционные CSS-селекторы ненадёжны. Помечаем
  // найденные панели атрибутом data-aph-hide; скрывает правило
  // [data-aph-hide], а при ребилде MutationObserver переметает заново.
  function detectPlayerJS() {
    const root = document.querySelector('#playerjs, .pj-player, [id^="playerjs"], .playerjs');
    if (!root) return 0;
    const inner = root.querySelector('[id^="oframe"], video');
    if (!inner) return 0;
    const rRect = root.getBoundingClientRect();
    if (!rRect.width || !rRect.height) return 0;
    const bottomZoneY = rRect.bottom - rRect.height * 0.3;
    const cx = rRect.left + rRect.width / 2;
    const cy = rRect.top + rRect.height / 2;
    const video = root.querySelector('video');
    let count = 0;

    const mark = (el) => {
      el.setAttribute('data-aph-hide', '');
      count++;
    };
    const addCandidates = () => {
      for (const el of descendants(root, 6)) {
        if (el === root || el === video) continue;
        if (el.hasAttribute('data-aph-hide')) continue;
        const cs = window.getComputedStyle(el);
        if (cs.position !== 'absolute' && cs.position !== 'fixed') continue;
        if (cs.visibility === 'hidden' || cs.display === 'none') continue;
        candidates.push(el);
      }
    };

    // 1) широкие полосы: прогресс-бар, панель снизу, градиент, центральный big-play
    for (const el of descendants(root, 6)) {
      if (el === root || el === video) continue;
      const cs = window.getComputedStyle(el);
      if (cs.position !== 'absolute' && cs.position !== 'fixed') continue;
      if (cs.visibility === 'hidden' || cs.display === 'none') continue;
      const r = el.getBoundingClientRect();
      if (r.width < rRect.width * 0.5 || r.height < 6) continue;
      if (r.height > Math.min(300, rRect.height * 0.5)) continue;
      const nearBottom = r.top >= bottomZoneY - 6;
      const isCenterOverlay =
        Math.abs(r.left + r.width / 2 - cx) < rRect.width * 0.25 &&
        Math.abs(r.top + r.height / 2 - cy) < rRect.height * 0.35 &&
        r.width <= rRect.width * 0.6 &&
        r.height <= 200;
      if (nearBottom || isCenterOverlay) mark(el);
    }

    // 2) мелкие фрагменты интерфейса, растянутые по зоне панели:
    //    кнопки, метки времени/названия, иконки (у них нет классов,
    //    pointer-events:none, маленькие размеры — полосы их не ловят)
    const hasPointer = (n) => {
      const c = window.getComputedStyle(n);
      return c.pointerEvents === 'auto' || c.cursor === 'pointer';
    };
    const candidates = [];
    addCandidates();
    for (const el of candidates) {
      const r = el.getBoundingClientRect();
      if (r.width < 8 || r.height < 6) continue;
      // полноэкранные слои (видео-обёртка, оверлей) не трогаем
      if (r.width >= rRect.width * 0.9 && r.height >= rRect.height * 0.4) continue;
      const nearBottom = r.top >= bottomZoneY - 6;
      const nearTop = r.bottom <= rRect.top + 60;
      const nearCenter =
        Math.abs(r.left + r.width / 2 - cx) < rRect.width * 0.25 &&
        Math.abs(r.top + r.height / 2 - cy) < rRect.height * 0.35;
      if (!nearBottom && !nearTop && !nearCenter) continue;
      if (el.querySelector('noindex')) { mark(el); continue; } // метка времени/названия
      if (el.querySelector('svg')) { mark(el); continue; }     // иконка/кнопка
      if (hasPointer(el)) { mark(el); continue; }
      let cue = false;
      for (const d of descendants(el, 3)) {
        if (hasPointer(d)) { cue = true; break; }
      }
      if (cue) { mark(el); continue; }
      // текст в зоне панели (не в центре, чтобы не задеть субтитры)
      const text = (el.textContent || '').trim();
      if (text && (nearBottom || nearTop) && r.width <= rRect.width * 0.5 && r.height <= 90) {
        mark(el);
      }
    }
    return count;
  }

  function detectAll() {
    const videos = [...document.querySelectorAll('video')];
    const hasVideo = videos.length > 0;

    if (hasVideo) {
      for (const p of KNOWN_PLAYERS) p.selectors.forEach((s) => activeSelectors.add(s));
    }

    for (const video of videos) {
      const vRect = video.getBoundingClientRect();
      if (vRect.width < MIN_VIDEO || vRect.height < 20) continue;
      appliedVideos.add(video);
      detectGeneric(video, vRect);
    }

    detectPlayerJS();

    syncStyle();
  }

  // ---------- сохранение правил ----------
  async function saveRule(selector) {
    const rec = hostRules.get(rootHost) || { paused: false, rules: [] };
    if (!rec.rules.includes(selector)) rec.rules.push(selector);
    hostRules.set(rootHost, rec);
    await persistHostRules();
    syncStyle();
    chrome.runtime.sendMessage({ type: 'aph:pickDone', host: rootHost, count: rec.rules.length }).catch(() => {});
  }

  // ---------- режим «указать элемент» ----------
  const frameHasPlayer = () => {
    if (document.querySelector('video, #playerjs, .pj-player, [id^="playerjs"], .playerjs')) return true;
    for (const p of KNOWN_PLAYERS) {
      for (const s of p.selectors) {
        try { if (document.querySelector(s)) return true; } catch (e) {}
      }
    }
    return false;
  };

  // единый выход из пикера + синхронизация по фреймам (родителю) —
  // чтобы Esc в одном фрейме гасил пикер и в остальных
  let announcedExit = false;
  const announceExitPick = () => {
    try { window.parent.postMessage({ __aph: true, action: 'exitPick' }, '*'); } catch (e) {}
  };

  function exitPickMode(broadcast) {
    if (pickState) {
      pickState.stopPick();
      pickState = null;
    }
    if (broadcast && !announcedExit) {
      announcedExit = true;
      announceExitPick();
    }
  }

  function startPick() {
    if (pickState) return;
    if (!frameHasPlayer()) return;

    announcedExit = false;

    const overlay = document.createElement('div');
    overlay.id = '__aphPickLayer';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
    overlay.innerHTML = `
      <div id="__aphPickHigh" style="position:absolute;pointer-events:none;display:none;border:2px solid #7C4DFF;border-radius:6px;background:rgba(124,77,255,.16);box-sizing:border-box;"></div>
      <div id="__aphPickTip" style="position:fixed;left:12px;top:12px;background:rgba(20,23,31,.92);color:#fff;font:13px/1.4 system-ui;padding:8px 12px;border-radius:10px;box-shadow:0 4px 20px rgba(0,0,0,.4);border:1px solid rgba(255,255,255,.12);">
        Кликни по панели управления, чтобы скрыть · <b>[Esc]</b> — отмена
      </div>
      <div id="__aphPickDlg" style="position:fixed;left:50%;top:42%;transform:translate(-50%,-50%);pointer-events:auto;background:rgba(20,23,31,.97);color:#fff;font:14px/1.5 system-ui;padding:18px 20px;border-radius:14px;box-shadow:0 10px 40px rgba(0,0,0,.5);border:1px solid rgba(255,255,255,.14);width:340px;display:none;text-align:left;box-sizing:border-box;">
        <div style="margin-bottom:10px;font-weight:600;font-size:15px;">Скрыть этот элемент?</div>
        <div style="color:#aab2c4;margin-bottom:16px;word-break:break-all;font-size:12px;" id="__aphPickSelLabel"></div>
        <div style="display:flex;gap:8px;justify-content:flex-end;">
          <button data-act="cancel" type="button" style="flex:1;background:#2a2f3c;border:1px solid #3a4152;color:#cfd6e3;padding:8px 12px;border-radius:9px;cursor:pointer;font:inherit;">Отмена</button>
          <button data-act="ok" type="button" style="flex:1;background:#7C4DFF;border:none;color:#fff;padding:8px 12px;border-radius:9px;cursor:pointer;font:inherit;font-weight:600;">Скрыть</button>
        </div>
      </div>`;
    (document.body || document.documentElement).appendChild(overlay);

    const high = overlay.querySelector('#__aphPickHigh');
    const dlg = overlay.querySelector('#__aphPickDlg');
    const label = overlay.querySelector('#__aphPickSelLabel');
    const okBtn = overlay.querySelector('[data-act="ok"]');
    const cancelBtn = overlay.querySelector('[data-act="cancel"]');
    let pendingEl = null;
    let pendingSel = null;

    const hideHigh = () => {
      high.style.display = 'none';
    };

    const hideDlg = () => {
      dlg.style.display = 'none';
      hideHigh();
    };

    const showHigh = (x, y) => {
      if (dlg.style.display !== 'none') {
        hideHigh();
        return;
      }
      const el = document.elementFromPoint(x, y);
      if (!el || el.closest('#__aphPickLayer')) {
        hideHigh();
        return;
      }
      const r = el.getBoundingClientRect();
      high.style.left = r.left + 'px';
      high.style.top = r.top + 'px';
      high.style.width = r.width + 'px';
      high.style.height = r.height + 'px';
      high.style.display = 'block';
    };

    const onMove = (e) => showHigh(e.clientX, e.clientY);

    // клик при просмотре страницы
    const onScanClick = (e) => {
      if (e.button !== 0) return;
      if (dlg.style.display !== 'none') {
        // диалог открыт: пропускаем клики по самому диалогу (кнопки!),
        // остальные клики на страницу блокируем
        if (e.target instanceof Element && e.target.closest('#__aphPickDlg')) return;
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const el = e.target;
      if (!el || el.nodeType !== 1) return;
      const bar = resolveBar(el) || el;
      pendingEl = bar;
      pendingSel = window.selectorsFor(bar);
      label.textContent = pendingSel ? `Селектор: ${pendingSel}` : 'Не удалось построить селектор.';
      okBtn.style.display = pendingSel ? '' : 'none';
      hideHigh();
      dlg.style.display = 'block';
    };

    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      if (dlg.style.display !== 'none') {
        hideDlg(); // первый Esc — закрыть диалог, продолжить выбор
        return;
      }
      exitPickMode(true); // второй Esc — выйти из режима (и из всех фреймов)
    };

    okBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (pendingSel) saveRule(pendingSel);
      hideDlg();
      exitPickMode(true);
    });

    cancelBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      hideDlg();
    });

    function stopPick() {
      document.removeEventListener('mousemove', onMove, true);
      document.removeEventListener('click', onScanClick, true);
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      pickState = null;
    }

    document.addEventListener('mousemove', onMove, true);
    document.addEventListener('click', onScanClick, true);
    document.addEventListener('keydown', onKey, true);

    pickState = { overlay, stopPick };
  }

  // поднимаемся к «панели» от кликнутого элемента
  function resolveBar(el) {
    const annotated = el.closest('[data-aph-hide]');
    if (annotated) return annotated;
    let node = el;
    for (let i = 0; i < 5 && node; i++) {
      if (node.nodeType !== 1) return null;
      const r = node.getBoundingClientRect();
      if (r.width >= 200 && r.height <= r.width * 0.4 && (hasInteractive(node) || CONTROL_HINT_RE.test(String(node.className || '')))) {
        return node;
      }
      node = node.parentElement;
    }
    return el;
  }

  // ---------- применение состояния ----------
  function applyEnabledState() {
    if (enabled) detectAll();
    else syncStyle();
  }

  // ---------- отладка/тесты (управление через CDP postMessage) ----------
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (!d || !d.__aph) return;
    try {
      if (d.action === 'enable') {
        enabled = !!d.value;
        chrome.storage.sync.set({ enabled });
        applyEnabledState();
      } else if (d.action === 'scan') {
        detectAll();
      } else if (d.action === 'enterPick') {
        startPick();
      } else if (d.action === 'getState') {
        e.source.postMessage(
          { __aph: true, action: 'state', enabled, host: rootHost, selectors: [...activeSelectors] },
          '*'
        );
      } else if (d.action === 'exitPick') {
        exitPickMode(true);
      }
    } catch (err) {
      console.warn('[AllPlay Hider] aph bridge error', err);
    }
  });

  // ---------- сообщения ----------
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.type) {
      case 'aph:setEnabled':
        enabled = !!msg.enabled;
        chrome.storage.sync.set({ enabled });
        applyEnabledState();
        sendResponse({ ok: true });
        break;
      case 'aph:getState':
        sendResponse({ enabled, host: rootHost, paused: !!(hostRules.get(rootHost) || {}).paused });
        break;
      case 'aph:enterPick':
        startPick();
        sendResponse({ ok: true });
        break;
      case 'aph:removeHostRules':
        hostRules.delete(msg.host);
        persistHostRules().then(syncStyle);
        sendResponse({ ok: true });
        break;
      case 'aph:toggleHostPause':
        (async () => {
          const rec = hostRules.get(msg.host) || { paused: false, rules: [] };
          rec.paused = !!msg.paused;
          hostRules.set(msg.host, rec);
          await persistHostRules();
          syncStyle();
        })();
        sendResponse({ ok: true });
        break;
    }
    return true;
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.enabled) {
      enabled = !!changes.enabled.newValue;
      applyEnabledState();
    }
    if (area === 'local' && changes[HOST_RULES_KEY]) {
      hostRules = new Map(Object.entries(changes[HOST_RULES_KEY].newValue || {}));
      syncStyle();
    }
  });

  // ---------- init ----------
  const init = async () => {
    enabled = await loadSync();
    await loadLocal();
    if (document.head) ensureStyle();
    detectAll();

    let mTimer = null;
    new MutationObserver(() => {
      if (mTimer) return;
      mTimer = setTimeout(() => {
        mTimer = null;
        if (!enabled) return;
        detectAll();
      }, 400);
    }).observe(document.documentElement, { childList: true, subtree: true });
  };

  init();
})();