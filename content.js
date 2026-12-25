// Прячет всё, что плеер рисует поверх видео: полосу прогресса, кнопки, градиенты, «Пропустить
// заставку», значок паузы. Картинка и субтитры остаются.
//
// Принцип: не искать «похожее на панель» (у каждого плеера она своя), а наоборот — внутри плеера
// прятать ВСЁ, кроме самого видео и субтитров. Поэтому незнакомый плеер работает так же, как известный.
//
//  - прячем, когда видео пошло: до старта видны кнопка запуска, выбор серии и озвучки;
//  - прячем прозрачностью, а не display:none: размеры не меняются, плеер не ломается, клавиши работают;
//  - спрятанные кнопки не ловят мышь (случайно не перемотать), щелчок по видео по-прежнему ставит паузу;
//  - видео кончилось или сменилось — управление возвращается само.
(() => {
  "use strict";
  if (globalThis.__aph) return;

  // Адрес самой вкладки: плеер почти всегда во фрейме с другого домена, а выключают «на этом сайте»
  const ancestors = location.ancestorOrigins;
  const topOrigin = ancestors && ancestors.length ? ancestors[ancestors.length - 1] : location.origin;
  const hostOf = (origin) => {
    try {
      return new URL(origin).hostname;
    } catch (e) {
      return "";
    }
  };
  const siteHost = hostOf(topOrigin);
  const frameHost = location.hostname || siteHost;
  // YouTube — забота «Сводки комментариев YouTube» (и её библиотеки, страницы расширения).
  const YOUTUBE = /(^|\.)youtube(-nocookie)?\.com$/;
  if (YOUTUBE.test(siteHost) || topOrigin.startsWith("chrome-extension:")) return;
  // Ролик YouTube, вставленный на другой сайт, и видео в поиске Google обычно просто пролистывают —
  // полоса прогресса там видна, пока в окошке не включено «И во вставках YouTube».
  const embed = YOUTUBE.test(frameHost) || /^(www\.)?google\.[a-z.]+$/.test(siteHost);

  const RULES_KEY = "aphRulesByHost"; // адрес → { paused, rules: [селектор] }
  const MARK = "data-aph"; // "ctl" — спрятано и не ловит мышь; "layer" — прозрачный слой, щелчки ловит
  const VIDEO_MARK = "data-aph-video";
  const MIN_W = 240;
  const MIN_H = 135;
  const AD_MAX = 120; // секунд

  // контейнеры известных плееров: граница плеера точно здесь, даже если видео в нём с полями
  const KNOWN_ROOTS =
    ".allplay, .plyr, .video-js, .jwplayer, .html5-video-player, #playerjs, [id^='playerjs'], .pj-player, .playerjs, " +
    ".shaka-video-container, .dplayer, .art-video-player, .fp-player, .flowplayer, .mejs__container, .clappr-player, [data-player], " +
    ".vp-player-layout, .kaltura-player-container, media-player, media-controller, media-theme, vk-video-player, .videoplayer";
  const CONTROL_RE = /(^|[\s_-])(controls?|control-?bar|progress|seek-?bar|scrubber|timeline|skip|big-?play)([\s_-]|$)/i;
  const SUBS_RE = /(^|[\s_-])(subtitles?|subs?|captions?|cues?|libass|jassub|octopus|text-?tracks?|text-?container|danmaku|danmu)([\s_-]|$)/i;
  const NOT_SUBS_RE = /(^|[\s_-])(btn|button|menu|settings?|toggle|icon|controls?|select|list|items?|switch|tooltip|popup|off|on)([\s_-]|$)/i;
  const IGNORE = new Set(["SCRIPT", "STYLE", "LINK", "META", "TITLE", "TEMPLATE", "NOSCRIPT", "TRACK", "SOURCE", "BR"]);

  let enabled = false;
  let embeds = false; // «И во вставках YouTube»
  let hostRules = {};
  let sessions = new Map(); // video → сеанс
  const styles = new Map(); // документ или теневой корень → <style>
  const watched = new WeakSet(); // корни, где уже слушаем события видео

  const active = () => enabled && (!embed || embeds) && !hostRules[siteHost]?.paused;
  // расширение обновилось, а вкладка старая: клавиша и окошко до этого скрипта уже не достучатся —
  // возвращаем управление, иначе его не вернуть без обновления страницы
  function orphaned() {
    if (chrome.runtime?.id) return false;
    if (enabled) {
      enabled = false;
      apply();
    }
    return true;
  }

  // ---------- дерево «как на экране»: с теневыми корнями и слотами ----------
  function shadowOf(el) {
    if (el.shadowRoot) return el.shadowRoot;
    if (!el.localName?.includes("-")) return null;
    try {
      const s = chrome.dom?.openOrClosedShadowRoot(el);
      return s && !s.querySelector("slot") ? s : null; // закрытый корень со слотами наружу не разобрать
    } catch (e) {
      return null;
    }
  }
  const flatParent = (n) => n.assignedSlot || n.parentElement || (n.getRootNode() instanceof ShadowRoot ? n.getRootNode().host : null);
  function flatChildren(el) {
    const s = shadowOf(el);
    if (s) return [...s.children];
    if (el.localName === "slot") {
      const a = el.assignedElements();
      if (a.length) return a;
    }
    return [...el.children];
  }

  const words = (el) => {
    const cls = typeof el.className === "string" ? el.className : el.getAttribute("class") || "";
    return `${el.localName} ${el.id || ""} ${cls}`.replace(/([a-z])([A-Z])/g, "$1-$2");
  };

  // ---------- где кончается плеер ----------
  function playerRoot(video) {
    const v = video.getBoundingClientRect();
    const fs = document.fullscreenElement;
    const inFrame = window !== window.top;
    let root = null;
    for (let n = flatParent(video), i = 0; n && i < 25; n = flatParent(n), i++) {
      if (n === document.documentElement) break;
      if (n === document.body) {
        // страница-плеер во фрейме: видео занимает её целиком (хотя бы по одной стороне)
        if (inFrame && (v.width >= innerWidth * 0.9 || v.height >= innerHeight * 0.9)) root = n;
        break;
      }
      const r = n.getBoundingClientRect();
      if (!r.width || !r.height) {
        if (!root) root = n; // display: contents или контейнер, у которого все дети absolute
        continue;
      }
      // чуть больше видео: по бокам почти вплотную, снизу — место под панель
      const fits = r.width <= v.width * 1.15 + 8 && r.height <= v.height * 1.15 + 70;
      // весь экран: сам полноэкранный элемент и всё внутри него — плеер (поля у видео могут быть любыми)
      const inFs = fs && fs !== document.documentElement && fs !== document.body && (n === fs || fs.contains(n));
      if (fits || inFs || n.matches(KNOWN_ROOTS)) root = n;
    }
    return root;
  }

  // ---------- что оставить ----------
  function isSubs(el) {
    const w = words(el);
    return SUBS_RE.test(w) && !NOT_SUBS_RE.test(w) && !el.matches("button, a, input, svg, [role='button']") && !el.querySelector("button, input, [role='button'], [class*='control'], [class*='progress']");
  }
  // Субтитры без имён (PlayerJS рисует их безымянными блоками): текст в нижней трети по центру,
  // без кнопок и картинок, не время «12:30»
  function isBareSubs(el, r, v) {
    if (el.id || el.getAttribute("class") || r.width < 4 || r.bottom < v.top + v.height * 0.55) return false;
    if (Math.abs(r.left + r.width / 2 - (v.left + v.width / 2)) > v.width * 0.06) return false;
    const text = (el.textContent || "").trim();
    if (text.length < 2 || text.length > 300 || /\d:\d\d/.test(text)) return false;
    if (el.querySelector("svg, img, button, input, a, canvas")) return false;
    const cs = getComputedStyle(el);
    return cs.cursor !== "pointer" && cs.textAlign === "center";
  }
  const share = (r, v) => {
    const w = Math.min(r.right, v.right) - Math.max(r.left, v.left);
    const h = Math.min(r.bottom, v.bottom) - Math.max(r.top, v.top);
    return w > 0 && h > 0 ? (w * h) / (v.width * v.height) : 0;
  };

  // ---------- разметка: сначала только чтение, потом запись (без лишних пересчётов страницы) ----------
  function collect(session) {
    const { video, root, subs } = session;
    const v = video.getBoundingClientRect();
    const marks = new Map(); // элемент → "ctl" | "layer"
    const scopes = new Set([video.getRootNode()]);
    if (!root || !v.width) return { marks, scopes };
    const path = new Set();
    for (let n = video; n; n = flatParent(n)) path.add(n);

    // true — внутри есть то, что должно остаться видно (значит, сам элемент прозрачным делать нельзя)
    const hide = (el) => {
      if (IGNORE.has(el.tagName) || el.id?.startsWith("aph-")) return false;
      if (el === video || el.tagName === "VIDEO") return true;
      const r = el.getBoundingClientRect();
      const part = share(r, v);
      if ((el.tagName === "CANVAS" || el.tagName === "IFRAME") && part > 0.5) return true; // субтитры libass, вложенный плеер
      // обёртку самого видео субтитрами не считаем, даже с классом вроде has-subtitles
      const onPath = path.has(el);
      if (!onPath) {
        if (subs.has(el) || isSubs(el)) return true;
        if (isBareSubs(el, r, v)) {
          subs.add(el); // между репликами блок пуст — запоминаем, чтобы субтитры не мигали
          return true;
        }
      }
      if (el instanceof SVGElement) {
        marks.set(el, "ctl");
        scopes.add(el.getRootNode());
        return false;
      }
      let keep = onPath;
      const kids = flatChildren(el);
      for (const k of kids) if (hide(k)) keep = true;
      if (keep) return true;
      // рядом с картинкой, но не поверх неё — не плеер (описание, список серий); панель под видео — плеер
      if (r.width && r.height && !part && !CONTROL_RE.test(words(el))) {
        for (const k of kids) if (!marks.has(k)) return true;
        return kids.length === 0;
      }
      // слой во весь кадр (или обёртка вокруг такого) должен ловить щелчок — на нём пауза
      const big = (r.width >= v.width * 0.8 && r.height >= v.height * 0.7) || kids.some((k) => marks.get(k) === "layer");
      marks.set(el, big ? "layer" : "ctl");
      scopes.add(el.getRootNode());
      return false;
    };
    for (const k of flatChildren(root)) hide(k);
    return { marks, scopes };
  }

  function scan(session) {
    session.timer = 0;
    if (orphaned()) return;
    if (!session.video.isConnected) return stop(session);
    const root = playerRoot(session.video);
    if (root !== session.root) {
      session.root = root;
      observe(session);
    }
    const { marks, scopes } = collect(session);
    for (const el of session.marks) {
      if (!marks.has(el)) el.removeAttribute(MARK);
    }
    for (const [el, kind] of marks) {
      if (el.getAttribute(MARK) !== kind) el.setAttribute(MARK, kind);
    }
    session.marks = new Set(marks.keys());
    if (!session.video.hasAttribute(VIDEO_MARK)) session.video.setAttribute(VIDEO_MARK, "");
    for (const s of scopes) {
      ensureStyle(s);
      if (s !== document) observeRoot(session, s);
    }
  }
  // не чаще раза в 250 мс, сколько бы раз плеер себя ни перерисовал
  const rescan = (session) => {
    if (!session.timer) session.timer = setTimeout(scan, 250, session);
  };

  // счётчик времени меняет один текст по нескольку раз в секунду — это не повод размечать всё заново
  // (безымянные блоки не пропускаем: там могут быть субтитры)
  const matters = (m) => [...m.addedNodes].some((n) => n.nodeType === 1) || (m.addedNodes.length > 0 && !m.target.id && !m.target.className);
  const OBSERVE = { childList: true, subtree: true };
  function observe(session) {
    session.mo.disconnect();
    session.seen = new Set();
    if (session.root) session.mo.observe(session.root, OBSERVE);
  }
  function observeRoot(session, scope) {
    if (session.seen.has(scope)) return;
    session.seen.add(scope);
    session.mo.observe(scope, OBSERVE);
  }

  // Реклама перед серией — отдельный короткий ролик поверх основного видео (Kodik, PlayerJS).
  // Пока он идёт, ничего не прячем: нужна кнопка «Пропустить».
  function under(video) {
    if (!(video.duration <= AD_MAX)) return [];
    const r = video.getBoundingClientRect();
    return [...video.getRootNode().querySelectorAll("video")].filter((o) => o !== video && !(o.duration <= video.duration) && share(o.getBoundingClientRect(), r) > 0.5);
  }

  // Реклама бывает и в своём фрейме внутри фрейма плеера (VPAID, Google IMA): других видео отсюда не видно
  const adFrame = (video) => window !== window.top && window.parent !== window.top && video.duration <= AD_MAX;

  const adOver = (video) => [...video.getRootNode().querySelectorAll("video")].some((o) => o !== video && !o.paused && !o.ended && under(o).includes(video));

  function start(video) {
    if (adFrame(video)) {
      // реклама посреди серии: плеер снаружи должен показать свою кнопку «Пропустить»
      chrome.runtime.sendMessage({ type: "aph:ad" }).catch(() => {});
      return;
    }
    const main = under(video);
    if (main.length) {
      for (const o of main) if (sessions.has(o)) stop(sessions.get(o));
      return;
    }
    if (sessions.has(video)) return rescan(sessions.get(video));
    const r = video.getBoundingClientRect();
    if (r.width < MIN_W || r.height < MIN_H) return;
    if (video.muted && video.loop) return; // фоновые ролики и превью при наведении
    const session = { video, root: null, marks: new Set(), subs: new WeakSet(), timer: 0, seen: new Set() };
    session.mo = new MutationObserver((list) => list.some(matters) && rescan(session));
    session.ro = new ResizeObserver(() => rescan(session));
    session.ro.observe(video);
    sessions.set(video, session);
    scan(session);
  }

  function stop(session) {
    clearTimeout(session.timer);
    session.mo.disconnect();
    session.ro.disconnect();
    for (const el of session.marks) el.removeAttribute(MARK);
    session.video.removeAttribute(VIDEO_MARK);
    sessions.delete(session.video);
  }

  // ---------- стиль ----------
  function css() {
    if (!active()) return "";
    const own = (hostRules[frameHost]?.rules || []).map((s) => `${s}{display:none!important}`);
    return [
      `[${MARK}]{opacity:0!important}`,
      `[${MARK}=ctl],[${MARK}=ctl] *{pointer-events:none!important}`,
      // встроенное управление браузера: атрибут controls не трогаем, поэтому клавиши и щелчок работают
      `video[${VIDEO_MARK}]::-webkit-media-controls{opacity:0!important}`,
      ...own,
    ].join("\n");
  }
  function ensureStyle(scope) {
    let el = styles.get(scope);
    if (el?.isConnected) return;
    el = document.createElement("style");
    el.id = "aph-style";
    el.textContent = css();
    (scope === document ? document.head || document.documentElement : scope).append(el);
    styles.set(scope, el);
  }
  function paint() {
    if (active() && hostRules[frameHost]?.rules?.length) ensureStyle(document);
    const text = css();
    for (const [scope, el] of styles) {
      if (el.isConnected) el.textContent = text;
      else styles.delete(scope);
    }
  }

  // ---------- события видео ----------
  const isVideo = (t) => t instanceof HTMLVideoElement;
  function listen(scope) {
    if (watched.has(scope)) return;
    watched.add(scope);
    scope.addEventListener("playing", (e) => active() && isVideo(e.target) && start(e.target), true);
    scope.addEventListener("ended", (e) => {
      if (sessions.has(e.target)) stop(sessions.get(e.target));
      else findLater(); // кончилась реклама, а серия под ней уже идёт
    }, true);
    // видео сломалось — должно быть видно сообщение плеера и «Повторить»
    scope.addEventListener("error", (e) => sessions.has(e.target) && stop(sessions.get(e.target)), true);
    // сменили серию: управление вернётся, если новая не пошла сама (смена качества — тоже emptied, но мигом)
    scope.addEventListener(
      "emptied",
      (e) => {
        const s = sessions.get(e.target);
        if (s) setTimeout(() => sessions.get(s.video) === s && s.video.readyState < 2 && stop(s), 4000);
      },
      true
    );
    for (const type of ["pause", "seeking", "loadedmetadata"]) scope.addEventListener(type, (e) => sessions.has(e.target) && rescan(sessions.get(e.target)), true);
  }

  // Видео, которые уже идут (расширение включили посреди серии), и видео в теневых корнях:
  // их события наружу не выходят, поэтому слушаем внутри корня
  function findVideos() {
    const visit = (scope, depth) => {
      listen(scope);
      for (const v of scope.querySelectorAll("video")) if (!v.ended && v.currentTime > 0 && v.readyState >= 2 && !adOver(v)) start(v);
      if (depth > 4) return;
      for (const el of scope.querySelectorAll("*")) {
        if (!el.localName.includes("-")) continue;
        const s = shadowOf(el);
        if (s) visit(s, depth + 1);
      }
    };
    visit(document, 0);
  }

  let findTimer = 0;
  const findLater = () => {
    if (!findTimer && active()) {
      findTimer = setTimeout(() => {
        findTimer = 0;
        if (active()) findVideos();
      }, 1000);
    }
  };

  function apply() {
    if (active()) findVideos();
    else for (const s of [...sessions.values()]) stop(s);
    paint();
  }

  listen(document);
  document.addEventListener("fullscreenchange", () => sessions.forEach(rescan));
  // мышь будит плеер: он может достроить кнопки или показать то, чего раньше не было
  let moved = 0;
  document.addEventListener(
    "pointermove",
    () => {
      if (!sessions.size || Date.now() - moved < 700) return;
      moved = Date.now();
      if (orphaned()) return;
      sessions.forEach(rescan);
    },
    { capture: true, passive: true }
  );
  // плеер в теневом корне появился позже: ищем после действия на странице, а не следим за каждой правкой
  document.addEventListener("pointerup", findLater, true);
  document.addEventListener("keyup", findLater, true);

  // ---------- плашка после горячей клавиши ----------
  function toast(text) {
    document.getElementById("aph-toast")?.remove();
    const host = document.createElement("div");
    host.id = "aph-toast";
    host.style.cssText =
      "all:initial!important;display:block!important;position:fixed!important;inset:0 0 auto 0!important;width:auto!important;height:0!important;overflow:visible!important;border:0!important;background:none!important;pointer-events:none!important;z-index:2147483647!important";
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`
      div { position: absolute; top: 16px; left: 50%; transform: translateX(-50%); box-sizing: border-box;
        width: max-content; max-width: calc(100vw - 32px); padding: 11px 22px; border-radius: 22px;
        background: rgba(28, 28, 30, .92); box-shadow: 0 8px 30px rgba(0, 0, 0, .4), inset 0 0 0 1px rgba(255, 255, 255, .08);
        color: #f1f1f1; font: 500 16px/22px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif; text-align: center; }
      @media (min-width: 1600px) { div { zoom: 1.15; } }`);
    const root = host.attachShadow({ mode: "open" });
    root.adoptedStyleSheets = [sheet];
    const pill = document.createElement("div");
    pill.setAttribute("role", "status");
    pill.textContent = text;
    root.append(pill);
    (document.body || document.documentElement).append(host);
    try {
      host.popover = "manual"; // верхний слой: видно и на весь экран
      host.showPopover();
    } catch (e) {
      /* останется по z-index */
    }
    setTimeout(() => host.remove(), 1400);
  }

  // ---------- настройки: окошко и горячая клавиша пишут в хранилище, все фреймы читают ----------
  const hasPlayer = () => [...document.querySelectorAll("video")].some((v) => v.getBoundingClientRect().width >= MIN_W) || sessions.size > 0;
  chrome.storage.onChanged.addListener((changes, area) => {
    const was = active();
    if (area === "sync" && (changes.enabled || changes.embeds)) {
      if (changes.enabled) enabled = Boolean(changes.enabled.newValue);
      if (changes.embeds) embeds = Boolean(changes.embeds.newValue);
    } else if (area === "local" && changes[RULES_KEY]) hostRules = changes[RULES_KEY].newValue || {};
    else return;
    const player = hasPlayer();
    apply();
    if (was !== active() && player && !document.hidden) toast(active() ? "Управление плеером скрыто" : "Управление плеером видно");
  });

  chrome.runtime.onMessage.addListener((m) => {
    if (m?.type === "aph:ad") for (const s of [...sessions.values()]) if (s.video.paused) stop(s);
  });

  async function init() {
    const [s, l] = await Promise.all([chrome.storage.sync.get(["enabled", "embeds"]), chrome.storage.local.get(RULES_KEY)]);
    enabled = Boolean(s.enabled);
    embeds = Boolean(s.embeds);
    hostRules = l[RULES_KEY] || {};
    apply();
  }

  async function saveRule(selector) {
    const all = (await chrome.storage.local.get(RULES_KEY))[RULES_KEY] || {};
    const rec = all[frameHost] || { paused: false, rules: [] };
    if (!rec.rules.includes(selector)) rec.rules.push(selector);
    all[frameHost] = rec;
    await chrome.storage.local.set({ [RULES_KEY]: all });
  }

  // есть ли внутри видео или фрейм (и в теневых корнях) — такое «Указать лишнее» прятать не даёт
  const holdsVideo = (el) => el.matches("video, iframe") || flatChildren(el).some(holdsVideo) || [...sessions.keys()].some((v) => el.contains(v));

  globalThis.__aph = { saveRule, holdsVideo, active, toast, MARK };
  void init();
})();
