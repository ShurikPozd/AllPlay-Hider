// «Указать лишнее»: щелчок по элементу страницы — и он спрятан на этом сайте навсегда.
// Запасной способ для того, что лежит вне плеера: плашки сайта поверх видео, логотипы.
(() => {
  "use strict";
  if (!globalThis.__aph || globalThis.__aph.picker) return;
  globalThis.__aph.picker = true;
  let stopPick = null;

  function startPick() {
    if (stopPick) return;
    const { MARK, holdsVideo, active, toast } = globalThis.__aph;
    if (!active()) {
      if (window === window.top) toast("Сначала включите скрытие на этом сайте");
      return;
    }
    const host = document.createElement("div");
    host.id = "aph-pick";
    host.style.cssText = "all:initial!important;position:fixed!important;inset:0!important;pointer-events:none!important;z-index:2147483647!important;background:none!important;border:0!important;width:auto!important;height:auto!important";
    const root = host.attachShadow({ mode: "open" });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`
      * { box-sizing: border-box; }
      [hidden] { display: none !important; }
      .frame { position: fixed; border: 2px solid #ff9a3d; border-radius: 6px; background: rgba(255, 154, 61, .22); }
      .bar { position: fixed; top: 16px; left: 50%; transform: translateX(-50%); width: max-content; max-width: calc(100vw - 32px);
        padding: 11px 22px; border-radius: 22px; background: rgba(28, 28, 30, .94); color: #f1f1f1; text-align: center;
        box-shadow: 0 8px 30px rgba(0, 0, 0, .4), inset 0 0 0 1px rgba(255, 255, 255, .08);
        font: 500 16px/24px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif; }
      kbd { display: inline-block; padding: 0 8px; border: 1px solid rgba(255, 255, 255, .28); border-radius: 6px; font: inherit; font-size: 14px; }
      .esc { white-space: nowrap; }`);
    root.adoptedStyleSheets = [sheet];
    const frame = document.createElement("div");
    frame.className = "frame";
    frame.hidden = true;
    root.append(frame);
    // подсказка — только в самой вкладке, чтобы не повторялась в каждом фрейме
    if (window === window.top) {
      const bar = document.createElement("div");
      bar.className = "bar";
      const esc = document.createElement("kbd");
      esc.textContent = "Esc";
      const cancel = document.createElement("span"); // «Esc — отмена» не разрывается переносом
      cancel.className = "esc";
      cancel.append(esc, " — отмена");
      bar.append("Щёлкните по тому, что спрятать. ", cancel);
      root.append(bar);
    }
    (document.body || document.documentElement).append(host);
    try {
      host.popover = "manual";
      host.showPopover();
    } catch (e) {
      /* останется по z-index */
    }

    // водяные знаки обычно не ловят мышь — на время выбора ловят все
    const catchAll = document.createElement("style");
    catchAll.textContent = "*{pointer-events:auto!important}";
    (document.head || document.documentElement).append(catchAll);

    let target = null;
    let last = null; // [элемент, можно ли его прятать] — чтобы не обходить его при каждом движении мыши
    const pickAt = (x, y) => {
      // уже спрятанное не видно, а прозрачный слой плеера ещё и ловит щелчок для паузы — пропускаем
      const el = document.elementsFromPoint(x, y).find((e) => !e.closest(`[${MARK}], #aph-pick, #aph-toast`) && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
      // само видео, вложенный фрейм и всю страницу прятать нельзя
      if (!el || el === document.body || el === document.documentElement) return null;
      if (last?.[0] !== el) last = [el, !holdsVideo(el)];
      return last[1] ? el : null;
    };
    const onMove = (e) => {
      target = pickAt(e.clientX, e.clientY);
      frame.hidden = !target;
      if (!target) return;
      const r = target.getBoundingClientRect();
      Object.assign(frame.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
    };
    const block = (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const onClick = (e) => {
      block(e);
      const el = pickAt(e.clientX, e.clientY);
      if (!el) return;
      const selector = globalThis.selectorsFor(el);
      if (selector) void globalThis.__aph.saveRule(selector);
      finish(true);
    };
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      block(e);
      finish(true);
    };
    const events = [["pointermove", onMove], ["click", onClick], ["keydown", onKey], ["pointerdown", block], ["mousedown", block], ["pointerup", block], ["mouseup", block]];
    for (const [t, f] of events) window.addEventListener(t, f, true);
    stopPick = () => {
      for (const [t, f] of events) window.removeEventListener(t, f, true);
      host.remove();
      catchAll.remove();
      stopPick = null;
    };
  }

  // everywhere — выйти и в остальных фреймах вкладки (через фон: сообщения страницы подделать нельзя)
  function finish(everywhere) {
    stopPick?.();
    if (everywhere) chrome.runtime.sendMessage({ type: "aph:pickEnd" }).catch(() => {});
  }

  chrome.runtime.onMessage.addListener((m) => {
    if (m?.type === "aph:pick") startPick();
    else if (m?.type === "aph:pickEnd") finish(false);
  });
})();
