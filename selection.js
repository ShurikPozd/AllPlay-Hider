// selection.js — генератор стабильных CSS-селекторов для элементов плеера
(() => {
  'use strict';

  const cssEscape = (v) => {
    const s = String(v);
    if (window.CSS && typeof CSS.escape === 'function') return CSS.escape(s);
    return s.replace(/(^[0-9-])|[^a-zA-Z0-9_-]/g, (c) => '\\' + c);
  };

  // состояние («открыто», «активно») меняется и бывает у чужих элементов: по нему запоминать нельзя
  const STATE = /^(is-|has-)?(true|false|yes|no|on|off|open(ed)?|closed?|active|inactive|show(n|ing)?|hide|hidden|visible|hover(ed)?|focus(ed)?|selected|disabled|enabled|playing|paused|loading|loaded|ready|fade|in|out)$/i;

  const isStableClass = (c) =>
    !STATE.test(c) &&
    c.length >= 2 &&
    c.length <= 40 &&
    !/^[0-9a-f]{8,}$/i.test(c) &&
    !/^\d+$/.test(c) &&
    !/[.{}\[\]#> ]/.test(c);

  const isStableId = (id) =>
    id.length >= 2 &&
    id.length <= 64 &&
    !/^\d+$/.test(id) &&
    !/[^a-zA-Z0-9_:\-.]/.test(id);

  const indexOf = (el) => Array.prototype.indexOf.call(el.parentElement.children, el);

  function attrCandidate(el, attr) {
    const name = attr.name.toLowerCase();
    const val = el.getAttribute(attr.name);
    if (name.startsWith('data-aph')) return null; // наша собственная пометка
    if (!name.startsWith('data-') && !['id', 'aria-label'].includes(name)) return null;
    if (val == null || val === '') return null;
    if (STATE.test(val) || val.length > 60 || /^\d+$/.test(val)) return null;
    return {
      selector: `${el.tagName.toLowerCase()}[${cssEscape(name)}="${cssEscape(val)}"]`,
      score: 80,
    };
  }

  function classCandidate(el) {
    const classes = [...el.classList].filter(isStableClass);
    if (!classes.length) return null;
    const tag = el.tagName.toLowerCase();
    for (let n = Math.min(3, classes.length); n >= 1; n--) {
      const combos = [];
      for (let i = 0; i + n <= classes.length; i++) combos.push(classes.slice(i, i + n));
      combos.push(classes.slice(0, n));
      const hit = combos.find((cls) => {
        const sel = tag + cls.map((c) => '.' + cssEscape(c)).join('');
        try {
          return document.querySelectorAll(sel).length === 1;
        } catch (e) {
          return false;
        }
      });
      if (hit) return { selector: tag + hit.map((c) => '.' + cssEscape(c)).join(''), score: 62 + n * 4 };
    }
    return null;
  }

  function nthPath(el) {
    const chain = [];
    let node = el;
    while (node && node.nodeType === 1 && node.tagName !== 'BODY') {
      if (node.id && isStableId(node.id)) {
        return { anchor: '#' + cssEscape(node.id), chain, score: 92 };
      }
      if (node.dataset) {
        const dk = Object.keys(node.dataset).find((k) => {
          if (k.startsWith('aph')) return false;
          const v = node.dataset[k];
          return v && !STATE.test(v) && v.length >= 2 && v.length <= 40 && !/^\d+$/.test(v);
        });
        if (dk) {
          const attr = dk.replace(/([A-Z])/g, '-$1').toLowerCase();
          return { anchor: `[data-${cssEscape(attr)}="${cssEscape(node.dataset[dk])}"]`, chain, score: 86 };
        }
      }
      chain.unshift({ tag: node.tagName.toLowerCase(), nth: (node.parentElement ? indexOf(node) : 0) + 1 });
      node = node.parentElement;
    }
    return null;
  }

  const buildFromPath = (p) => p.anchor + p.chain.map((s) => ` > ${s.tag}:nth-child(${s.nth})`).join('');

  // гарантированный резервный путь от <html> — всегда возвращает селектор
  function fullPath(el) {
    const steps = [];
    let node = el;
    while (node && node.nodeType === 1 && node.tagName !== 'HTML') {
      const parent = node.parentElement;
      let nth = 1;
      if (parent) {
        let same = 0;
        for (const s of parent.children) {
          if (s.tagName === node.tagName) {
            same++;
            if (s === node) break;
          }
        }
        nth = same;
      }
      steps.unshift({ tag: node.tagName.toLowerCase(), nth });
      node = parent;
    }
    if (node && node.tagName === 'HTML') steps.unshift({ tag: 'html', nth: 1 });
    const selector = steps
      .map((s) => s.tag === 'html' ? s.tag : `${s.tag}:nth-of-type(${s.nth})`)
      .join(' > ');
    return { selector, force: true, score: 1 };
  }

  // только селектор, который находит ровно выбранный элемент, а не просто один какой-нибудь
  function uniquePick(cands, el) {
    const sorted = cands.filter(Boolean).sort((a, b) => b.score - a.score);
    for (const c of sorted) {
      if (c.force) return c.selector;
      try {
        const found = document.querySelectorAll(c.selector);
        if (found.length === 1 && found[0] === el) return c.selector;
      } catch (e) {}
    }
    const forced = sorted.find((c) => c.force);
    if (forced) return forced.selector;
    return null;
  }

  globalThis.selectorsFor = function (el) {
    if (!el || el.nodeType !== 1) return null;
    const cands = [];
    const idAttr = el.getAttribute('id');
    if (idAttr && isStableId(idAttr)) {
      const s = '#' + cssEscape(idAttr);
      try {
        if (document.querySelectorAll(s).length === 1) cands.push({ selector: s, score: 95 });
      } catch (e) {}
    }
    for (const attr of el.attributes || []) {
      const a = attrCandidate(el, attr);
      if (a) {
        try {
          if (document.querySelectorAll(a.selector).length === 1) cands.push(a);
        } catch (e) {}
      }
    }
    const cl = classCandidate(el);
    if (cl) {
      try {
        if (document.querySelectorAll(cl.selector).length === 1) cands.push(cl);
      } catch (e) {}
    }
    const p = nthPath(el);
    if (p) {
      const sel = buildFromPath(p);
      try {
        if (document.querySelectorAll(sel).length === 1) cands.push({ selector: sel, score: p.score });
      } catch (e) {}
    }
    const pick = uniquePick(cands, el);
    if (pick) return pick;
    // гарантированный резерв: путь от <html> — всегда находится и всегда уникален
    return fullPath(el).selector;
  };
})();