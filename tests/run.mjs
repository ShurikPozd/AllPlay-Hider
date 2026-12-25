// Проверка в настоящем Chrome без окна: node tests/run.mjs
// Страницы-плееры — свои (fixtures/), в сеть не ходит. Снимки «до/после»: APH_OUT=папка.
import { createServer } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { launch, sleep } from "./cdp.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const EXT = resolve(process.env.APH_EXT || join(HERE, ".."));
const OUT = process.env.APH_OUT;
if (OUT) mkdirSync(OUT, { recursive: true });

const server = createServer((q, s) => {
  try {
    const name = q.url.split("?")[0].slice(1);
    const body = readFileSync(join(HERE, "fixtures", name));
    s.writeHead(200, { "content-type": name.endsWith(".js") ? "text/javascript; charset=utf-8" : "text/html; charset=utf-8" }).end(body);
  } catch (e) {
    s.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, r));
const BASE = `http://localhost:${server.address().port}`;

const b = await launch();
let failed = 0;
const ok = (name, cond, extra = "") => {
  if (!cond) failed++;
  console.log(`${cond ? "ok  " : "FAIL"} ${name}${cond ? "" : " " + JSON.stringify(extra)}`);
};
const targets = new Map(); // sessionId → targetInfo
const errors = [];
b.on((m) => {
  if (m.method === "Target.attachedToTarget") {
    const { sessionId, targetInfo } = m.params;
    targets.set(sessionId, targetInfo);
    b.send("Runtime.enable", {}, sessionId).catch(() => {});
    if (targetInfo.type === "page") b.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, sessionId).catch(() => {});
  } else if (m.method === "Target.detachedFromTarget") targets.delete(m.params.sessionId);
  else if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
});
const ev = async (sid, expression) => {
  const r = await b.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true }, sid);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description);
  return r.result.value;
};
const find = async (pred) => {
  for (let i = 0; i < 50; i++, await sleep(100)) for (const [sid, t] of targets) if (pred(t)) return sid;
  throw new Error("цель не найдена");
};
const shot = async (sid, name) => {
  if (!OUT) return;
  const { data } = await b.send("Page.captureScreenshot", { format: "png" }, sid);
  writeFileSync(join(OUT, name + ".png"), Buffer.from(data, "base64"));
};
const click = async (sid, x, y) => {
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await b.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", clickCount: 1 }, sid);
};
// видно ли глазом: прозрачность по цепочке предков (с теневыми корнями)
const SEEN = `globalThis.seen ??= (el) => { if (!el) return null; for (let n = el; n; n = n.assignedSlot || n.parentElement || n.getRootNode().host) { const c = getComputedStyle(n); if (c.opacity === "0" || c.display === "none") return false; } return true; };0`;

try {
  const { id } = await b.send("Extensions.loadUnpacked", { path: EXT });
  await b.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  const sw = await find((t) => t.type === "service_worker" && t.url.includes(id));
  await sleep(500);
  ok("после установки включено", await ev(sw, "chrome.storage.sync.get('enabled').then(r=>r.enabled)"));
  const keys = await ev(sw, `chrome.commands.getAll().then(a=>a.filter(c=>!c.name.startsWith('_')).map(c=>c.shortcut))`);
  ok("горячие клавиши назначились", keys.length === 2 && keys.every(Boolean), keys);
  const set = async (on) => { await ev(sw, `chrome.storage.sync.set({enabled:${on}})`); await sleep(400); };
  const open = async (path) => {
    const { targetId } = await b.send("Target.createTarget", { url: BASE + "/" + path, newWindow: true, width: 1100, height: 860 });
    const sid = await find((t) => t.targetId === targetId);
    await sleep(900);
    await ev(sid, SEEN);
    return { sid, close: () => b.send("Target.closeTarget", { targetId }) };
  };

  console.log("— незнакомый плеер");
  let p = await open("unknown.html");
  const map = (ids) => `Object.fromEntries(${JSON.stringify(ids)}.map(i=>[i,seen(document.getElementById(i))]))`;
  let s = await ev(p.sid, map(["bar", "btns", "title", "skip", "subs"]));
  ok("до старта всё видно", Object.values(s).every(Boolean), s);
  await shot(p.sid, "unknown-before");
  await ev(p.sid, "v.play()"); await sleep(700);
  s = await ev(p.sid, map(["bar", "btns", "grad", "title", "skip"]));
  ok("пошло видео — управление спрятано", Object.values(s).every((x) => !x), s);
  s = await ev(p.sid, map(["v", "subs", "h", "desc", "next"]));
  ok("видео, субтитры и страница вокруг на месте", Object.values(s).every(Boolean), s);
  await shot(p.sid, "unknown-after");
  const mid = await ev(p.sid, "(()=>{const r=bar.getBoundingClientRect();return [r.left+300,r.top+3]})()");
  await click(p.sid, ...mid); await sleep(200);
  ok("щелчок по спрятанной полосе не перематывает", !(await ev(p.sid, "!!window.seeked")));
  ok("а ставит на паузу, как щелчок по видео", await ev(p.sid, "v.paused"));
  ok("на паузе всё ещё спрятано", !(await ev(p.sid, "seen(bar)||seen(btns)")));
  await ev(p.sid, "layer.insertAdjacentHTML('beforeend','<div id=late style=\"position:absolute;bottom:20px;right:20px\">HD</div>')"); await sleep(600);
  ok("дорисованная позже кнопка тоже спрятана", !(await ev(p.sid, "seen(late)")));
  await set(false);
  s = await ev(p.sid, map(["bar", "btns", "title", "skip", "late"]));
  ok("выключили — всё вернулось", Object.values(s).every(Boolean) && !(await ev(p.sid, "document.querySelector('[data-aph]')")), s);
  ok("плашка показана", await ev(p.sid, "!!document.getElementById('aph-toast')"));
  await set(true);
  ok("включили посреди серии — спрятано", !(await ev(p.sid, "seen(bar)")));
  await ev(p.sid, "v.dispatchEvent(new Event('ended'))"); await sleep(200);
  ok("серия кончилась — управление вернулось", await ev(p.sid, "seen(bar)"));
  await ev(p.sid, "v.play()"); await sleep(500);
  await ev(sw, `chrome.storage.local.set({aphRulesByHost:{localhost:{paused:true,rules:[]}}})`); await sleep(400);
  ok("сайт в исключениях — видно", await ev(p.sid, "seen(bar)"));
  await p.close();

  console.log("— плеер во фрейме с другого домена");
  p = await open("framed.html");
  const fr = await find((t) => t.type === "iframe");
  await ev(fr, SEEN);
  const parts = `Object.fromEntries([...document.querySelectorAll('[data-t]')].map(e=>[e.dataset.t,seen(e)]))`;
  await ev(fr, "v.play()"); await sleep(700);
  s = await ev(fr, parts);
  ok("исключение самого сайта действует и во фрейме", s.bar && s.time, s);
  await ev(sw, `chrome.storage.local.set({aphRulesByHost:{}})`); await sleep(600);
  s = await ev(fr, parts);
  ok("управление спрятано", !s.bar && !s.line && !s.time && !s.btn, s);
  ok("безымянные субтитры остались", s.subs, s);
  await shot(p.sid, "framed-after");
  await p.close();

  console.log("— ролик YouTube на чужом сайте и видео в поиске Google");
  p = await open("framed.html");
  // вместо настоящих YouTube и Google — те же страницы-плееры под их адресами
  b.on((m) => {
    if (m.method !== "Fetch.requestPaused") return;
    const name = new URL(m.params.request.url).pathname.split("/").pop();
    let body = "";
    try { body = readFileSync(join(HERE, "fixtures", name)).toString("base64"); } catch (e) { /* нет такого файла */ }
    b.send("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: body ? 200 : 404, responseHeaders: [{ name: "content-type", value: name.endsWith(".js") ? "text/javascript; charset=utf-8" : "text/html; charset=utf-8" }], body }, m.sessionId).catch(() => {});
  });
  await b.send("Fetch.enable", { patterns: [{ urlPattern: "https://www.youtube.com/*" }, { urlPattern: "https://www.google.com/*" }] });
  {
    await ev(p.sid, "f.src='https://www.youtube.com/embed/pjs.html'");
    // адрес фрейма меняется уже после подключения — спрашиваем у него самого
    let yt;
    for (let i = 0; i < 40 && !yt; i++, await sleep(100)) for (const [sid, t] of targets) if (t.type === "iframe" && (await ev(sid, "location.host").catch(() => "")) === "www.youtube.com") yt = sid;
    if (!yt) throw new Error("вставка YouTube не открылась");
    await sleep(900);
    await ev(yt, SEEN);
    await ev(yt, "v.play()"); await sleep(900);
    s = await ev(yt, parts);
    ok("во вставке YouTube управление видно", s.bar && s.time && !(await ev(yt, "!!document.querySelector('[data-aph]')")), s);
    await ev(sw, "chrome.storage.sync.set({embeds:true})"); await sleep(600);
    s = await ev(yt, parts);
    ok("включили «И во вставках YouTube» — спрятано", !s.bar && !s.time && s.subs, s);
    await ev(sw, "chrome.storage.sync.set({embeds:false})"); await sleep(500);
    s = await ev(yt, parts);
    ok("выключили — снова видно", s.bar && s.time, s);
  }
  await b.send("Page.navigate", { url: "https://www.google.com/unknown.html" }, p.sid); await sleep(1200);
  await ev(p.sid, SEEN);
  await ev(p.sid, "v.play()"); await sleep(700);
  ok("в поиске Google управление видно", await ev(p.sid, "location.host==='www.google.com' && !v.paused && seen(bar)"));
  await ev(sw, "chrome.storage.sync.set({embeds:true})"); await sleep(600);
  ok("в поиске Google — тоже по переключателю", !(await ev(p.sid, "seen(bar)")));
  await ev(sw, "chrome.storage.sync.set({embeds:false})"); await sleep(300);
  await p.close();

  console.log("— реклама перед серией");
  p = await open("unknown.html");
  await ev(p.sid, `(async()=>{const a=document.createElement('video');a.id='ad';a.style.cssText='position:absolute;inset:0;width:100%;height:100%';player.append(a);a.muted=true;a.src=await shortClip();
    skip.textContent='Пропустить рекламу';player.append(skip);return a.play()})()`);
  await sleep(600);
  ok("кнопка «Пропустить» видна", await ev(p.sid, "seen(skip)"));
  await ev(p.sid, "ad.remove();v.play()"); await sleep(700);
  ok("пошла серия — спрятано", !(await ev(p.sid, "seen(skip)||seen(bar)")));
  await p.close();

  console.log("— «Указать лишнее»");
  p = await open("unknown.html");
  const pick = () => ev(sw, "chrome.tabs.query({}).then(t=>Promise.all(t.map(x=>chrome.tabs.sendMessage(x.id,{type:'aph:pick'}).catch(()=>{}))))");
  await pick(); await sleep(300);
  ok("подсказка появилась", await ev(p.sid, "!!document.getElementById('aph-pick')"));
  await shot(p.sid, "pick");
  await b.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" }, p.sid); await sleep(200);
  ok("Esc отменяет", !(await ev(p.sid, "!!document.getElementById('aph-pick')")));
  await pick(); await sleep(300);
  await click(p.sid, ...(await ev(p.sid, "(()=>{const r=next.getBoundingClientRect();return [r.left+20,r.top+8]})()"))); await sleep(400);
  s = await ev(p.sid, map(["next", "desc", "h", "bar"]));
  ok("спрятан только указанный элемент", !s.next && s.desc && s.h && s.bar, s);
  ok("правило сохранилось", await ev(sw, "chrome.storage.local.get('aphRulesByHost').then(r=>r.aphRulesByHost.localhost?.rules.length===1)"));
  await ev(sw, "chrome.storage.local.set({aphRulesByHost:{}})"); await sleep(300);
  ok("правило убрали — элемент вернулся", await ev(p.sid, "seen(next)"));
  await p.close();

  console.log("— находки ревью");
  p = await open("unknown.html");
  await ev(p.sid, `player.className += ' has-subtitles';
    v.outerHTML='<div class="wrap has-subtitles" id="wrap" style="height:100%"></div>';wrap.append(Object.assign(document.createElement('video'),{id:'v'}));makeVideo(v);
    player.insertAdjacentHTML('beforeend','<div data-s style="position:absolute;left:0;right:0;bottom:40px;text-align:center">Реплика</div>');v.play()`);
  await sleep(700);
  ok("класс has-subtitles на обёртке не мешает", !(await ev(p.sid, "seen(bar)||seen(btns)")) && (await ev(p.sid, "seen(v)")));
  await ev(p.sid, "document.querySelector('[data-s]').textContent=''"); await sleep(500);
  ok("пустой блок субтитров не прячется между репликами", await ev(p.sid, "seen(document.querySelector('[data-s]'))"));
  await pick(); await sleep(200);
  await click(p.sid, 550, 250); await sleep(300);
  ok("щелчок по видео в режиме выбора ничего не ломает", await ev(sw, "chrome.storage.local.get('aphRulesByHost').then(r=>!r.aphRulesByHost?.localhost)"));
  await b.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" }, p.sid); await sleep(200);
  await ev(p.sid, "v.dispatchEvent(new Event('error'))"); await sleep(200);
  ok("видео сломалось — управление видно", await ev(p.sid, "seen(bar)"));
  await p.close();
  p = await open("unknown.html");
  await ev(p.sid, `document.body.insertAdjacentHTML('afterbegin','<div id="" data-w="1" style="height:20px">А</div><div data-w="2" style="height:20px">Б</div>');
    player.insertAdjacentHTML('beforeend','<i data-logo style="position:absolute;left:60px;top:200px;width:80px;height:40px;background:#0a0;pointer-events:none"></i>')`);
  const pickOn = async (q) => { await pick(); await sleep(200); await click(p.sid, ...(await ev(p.sid, `(()=>{const r=document.querySelector('${q}').getBoundingClientRect();return [r.left+15,r.top+9]})()`))); await sleep(350); };
  await pickOn('[data-w="1"]');
  s = await ev(p.sid, "[...document.querySelectorAll('[data-w]')].map(seen).concat(seen(player))");
  ok("безымянный блок спрятан один, соседи на месте", !s[0] && s[1] && s[2], s);
  await pickOn("[data-logo]");
  ok("логотип, не ловящий мышь, выбирается", !(await ev(p.sid, "seen(document.querySelector('[data-logo]'))")) && (await ev(p.sid, "seen(bar)")));
  await ev(sw, "chrome.storage.local.set({aphRulesByHost:{}})"); await sleep(200);
  await ev(p.sid, `document.body.insertAdjacentHTML('afterbegin','<div data-w="3" class="wm show" role="note" aria-hidden="true" data-state="open" style="height:20px">В</div>')`);
  await pickOn('[data-w="3"]');
  await ev(p.sid, `(()=>{const e=document.querySelector('[data-w="3"]');e.className='wm';e.ariaHidden='false';e.dataset.state='closed';
    document.body.insertAdjacentHTML('beforeend','<div data-w="4" class="show" role="note" aria-hidden="true" data-state="open" style="height:20px">Г</div>')})()`);
  s = await ev(p.sid, `[3,4].map(n=>getComputedStyle(document.querySelector('[data-w="'+n+'"]')).display)`);
  ok("правило держится не на временном состоянии", s[0] === "none" && s[1] !== "none", s);
  await ev(sw, "chrome.storage.local.set({aphRulesByHost:{}})");
  await set(false); await pick(); await sleep(200);
  ok("при выключенном скрытии выбор не начинается", !(await ev(p.sid, "!!document.getElementById('aph-pick')")));
  await set(true);
  await p.close();
  p = await open("adframe.html");
  const mid2 = await find((t) => t.type === "iframe");
  await sleep(1200);
  const inAd = "document.querySelector('iframe').contentDocument";
  await ev(mid2, SEEN);
  ok("реклама в своём фрейме: «Пропустить» видна", await ev(mid2, `!${inAd}.querySelector('video').paused && !${inAd}.querySelector('[data-aph]')`));
  await p.close();
  p = await open("shadow.html");
  await pick(); await sleep(200);
  await click(p.sid, 300, 200); await sleep(300);
  ok("плеер в теневом DOM целиком не спрятать", await ev(sw, "chrome.storage.local.get('aphRulesByHost').then(r=>!r.aphRulesByHost?.localhost)"));
  await p.close();

  console.log("— теневой DOM");
  p = await open("shadow.html");
  await ev(p.sid, "document.querySelector('x-open').shadowRoot.querySelector('video').play();v2.play()"); await sleep(300);
  await click(p.sid, 900, 700); await sleep(1500);
  s = await ev(p.sid, `[...document.querySelectorAll('x-open,x-slot')].map(h=>seen(h.shadowRoot.querySelector('.bb')))`);
  ok("панели спрятаны", s.every((x) => x === false), s);
  ok("видео видно", await ev(p.sid, "seen(v2)&&seen(document.querySelector('x-open').shadowRoot.querySelector('video'))"));
  await p.close();

  console.log("— встроенный плеер браузера");
  p = await open("native.html");
  await shot(p.sid, "native-before");
  await ev(p.sid, "v.play()"); await sleep(500);
  // стиль внутренней панели браузера прочитать нельзя — сравниваем картинку с тем же видео без управления
  const strip = async () => (await b.send("Page.captureScreenshot", { format: "png", clip: { x: 8, y: 440, width: 960, height: 100, scale: 1 } }, p.sid)).data;
  await b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 400, y: 300 }, p.sid); await sleep(500);
  const hidden = await strip();
  await ev(p.sid, "v.controls=false"); await sleep(300);
  const clean = await strip();
  await ev(p.sid, "v.controls=true"); await sleep(300);
  await set(false); await b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 420, y: 310 }, p.sid); await sleep(400);
  const shown = await strip();
  await set(true); await sleep(300);
  ok("панель прозрачна", hidden === clean && shown !== clean);
  await b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 400, y: 300 }, p.sid); await sleep(500);
  await shot(p.sid, "native-after");
  await click(p.sid, 400, 300); await sleep(500);
  ok("щелчок ставит паузу", await ev(p.sid, "v.paused"));
  await p.close();

  console.log("— окошко");
  for (const scheme of ["dark", "light"]) {
    const { targetId } = await b.send("Target.createTarget", { url: "about:blank" });
    const sid = await find((t) => t.targetId === targetId);
    await b.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] }, sid);
    await b.send("Emulation.setDeviceMetricsOverride", { width: 380, height: 600, deviceScaleFactor: 2, mobile: false }, sid);
    // окошко открыто отдельной вкладкой — подставляем сайт вместо самого окошка
    await b.send("Page.enable", {}, sid);
    await b.send("Page.addScriptToEvaluateOnNewDocument", { source: "chrome.tabs && (chrome.tabs.query = async () => [{ id: 1, url: 'https://anime.example/serial/3' }])" }, sid);
    await ev(sw, `chrome.storage.local.set({aphRulesByHost:{'player.example':{paused:false,rules:['#a','#b']}}})`);
    await b.send("Page.navigate", { url: `chrome-extension://${id}/popup.html` }, sid); await sleep(700);
    const h = await ev(sid, "document.documentElement.scrollHeight");
    await b.send("Emulation.setDeviceMetricsOverride", { width: 380, height: h, deviceScaleFactor: 2, mobile: false }, sid);
    ok(`${scheme}: окошко с одним правилом — без прокрутки (до 600)`, h <= 600, h);
    ok(`${scheme}: сайт и правило показаны, вбок не вылезает`, await ev(sid, "site.textContent==='anime.example' && !!document.querySelector('.rule') && document.documentElement.scrollWidth<=380"));
    await shot(sid, "popup-" + scheme);
    if (scheme === "dark") {
      await ev(sid, "embeds.click()"); await sleep(200);
      ok("переключатель вставок сохраняется", await ev(sw, "chrome.storage.sync.get('embeds').then(r=>r.embeds===true)"));
      await ev(sid, "embeds.click()"); await sleep(200);
      await ev(sid, "onSite.click()"); await sleep(200);
      ok("переключатель сайта сохраняется", await ev(sw, "chrome.storage.local.get('aphRulesByHost').then(r=>r.aphRulesByHost['anime.example']?.paused)"));
      await ev(sid, "document.querySelector('.rule button').click()"); await sleep(200);
      ok("«Вернуть» убирает правило", await ev(sw, "chrome.storage.local.get('aphRulesByHost').then(r=>!r.aphRulesByHost['player.example'])"));
    }
    if (scheme === "light") {
      const many = "Object.fromEntries(Array.from({length:14},(_,i)=>['site'+i+'.example',{paused:false,rules:['#a']}]))";
      await ev(sw, `chrome.storage.local.set({aphRulesByHost:${many}})`); await sleep(200);
      ok("длинный список: одна прокрутка под шапкой, вбок не вылезает", await ev(sid, "main.scrollHeight>main.clientHeight && document.documentElement.scrollHeight<=600 && main.scrollWidth<=main.clientWidth && Math.round(380-embeds.getBoundingClientRect().right)===16"));
      await b.send("Emulation.setDeviceMetricsOverride", { width: 380, height: 400, deviceScaleFactor: 1, mobile: false }, sid); await sleep(100);
      ok("низкое окошко: поперечной прокрутки нет", await ev(sid, "document.documentElement.clientHeight===innerHeight && innerHeight===400"));
      await b.send("Emulation.setDeviceMetricsOverride", { width: 380, height: 600, deviceScaleFactor: 2, mobile: false }, sid); await sleep(100);
      await ev(sid, "main.scrollTop=200;document.querySelectorAll('.rule button')[5].focus({preventScroll:true})");
      await ev(sw, `chrome.storage.local.set({aphRulesByHost:{...${many},'new.example':{paused:false,rules:['#b']}}})`); await sleep(200);
      ok("обновление списка не сбивает фокус и прокрутку", await ev(sid, "main.scrollTop===200 && document.activeElement===document.querySelectorAll('.rule button')[5] && document.querySelectorAll('.rule').length===15"));
      await ev(sid, "document.activeElement.click()"); await sleep(200);
      ok("после «Вернуть» фокус на соседней строке", await ev(sid, "document.activeElement===document.querySelectorAll('.rule button')[5] && document.querySelectorAll('.rule').length===14"));
      ok("клавиши Mac — каждая своей плашкой", (await ev(sid, "chrome.commands.getAll=async()=>[{name:'pick-element',shortcut:'⌥⇧E'}];renderKeys().then(()=>[...document.querySelectorAll('kbd')].map(k=>k.textContent).join(' '))")) === "⌥ ⇧ E");
      // во вкладке нет нашего скрипта: предлагаем обновить её, и кнопка обновляет именно её
      await ev(sid, "chrome.tabs.sendMessage = async () => { throw new Error('нет скрипта'); }; chrome.tabs.reload = async (n) => { window.reloaded = n; }; window.close = () => {}; pick.click()"); await sleep(200);
      ok("старая вкладка: вместо выбора кнопка «Обновить страницу»", await ev(sid, "document.getElementById('pick').hidden && !document.getElementById('reload').hidden"));
      await shot(sid, "popup-reload");
      await ev(sid, "document.getElementById('reload').click()"); await sleep(100);
      ok("кнопка обновляет эту вкладку", await ev(sid, "window.reloaded === 1"));
    }
    await b.send("Target.closeTarget", { targetId });
  }
  console.log("— расширение обновилось под открытой вкладкой");
  p = await open("unknown.html");
  await ev(p.sid, "v.play()"); await sleep(600);
  const wasHidden = !(await ev(p.sid, "seen(bar)"));
  await b.send("Extensions.loadUnpacked", { path: EXT }); await sleep(800);
  await b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 300, y: 300 }, p.sid); await sleep(400);
  ok("управление вернулось", wasHidden && (await ev(p.sid, "seen(bar)")), wasHidden);
  await p.close();
  ok("ошибок в коде нет", !errors.length, errors);
} catch (e) {
  failed++;
  console.log("FAIL прервано: " + e.stack);
} finally {
  await b.close();
  server.close();
}
console.log(failed ? `не прошло: ${failed}` : "всё прошло");
process.exit(failed ? 1 : 0);
