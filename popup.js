// Окошко только пишет в хранилище — плееры во всех фреймах и вкладках узнают об этом сами.
"use strict";
const RULES_KEY = "aphRulesByHost";
const $ = (id) => document.getElementById(id);
let tab = null;
let host = "";

const isYouTube = () => /(^|\.)youtube\.com$/.test(host);
const isGoogle = () => /^(www\.)?google\.[a-z.]+$/.test(host);
const readRules = async () => (await chrome.storage.local.get(RULES_KEY))[RULES_KEY] || {};
const plural = (n, one, few, many) => (n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many);

async function changeRules(change) {
  const all = await readRules();
  change(all);
  for (const [h, r] of Object.entries(all)) if (!r.paused && !r.rules?.length) delete all[h];
  await chrome.storage.local.set({ [RULES_KEY]: all });
}

async function render() {
  const [{ enabled, embeds }, all] = await Promise.all([chrome.storage.sync.get(["enabled", "embeds"]), readRules()]);
  $("enabled").checked = Boolean(enabled);
  $("embeds").checked = Boolean(enabled && embeds);
  $("embeds").disabled = !enabled;
  $("embedsRow").classList.toggle("dim", !enabled);

  const usable = Boolean(host) && !isYouTube() && (!isGoogle() || Boolean(embeds));
  $("siteRow").hidden = !usable;
  $("site").textContent = host;
  $("onSite").checked = Boolean(enabled) && !all[host]?.paused;
  $("onSite").disabled = !enabled;
  $("siteRow").classList.toggle("dim", !enabled);
  $("pickBlock").hidden = !usable || !enabled || Boolean(all[host]?.paused);
  $("note").hidden = usable || isGoogle(); // про Google — в подписи переключателя
  $("note").textContent = isYouTube() ? "На YouTube полосу прогресса прячет «Сводка комментариев YouTube»" : "На этой странице плееров нет";

  const list = Object.entries(all).filter(([, r]) => r.rules?.length);
  $("rulesBlock").hidden = !list.length;
  $("rules").replaceChildren(
    ...list.map(([h, r]) => {
      const row = document.createElement("div");
      row.className = "rule";
      const name = document.createElement("span");
      name.className = "host";
      name.textContent = `${h} · ${r.rules.length} ${plural(r.rules.length, "элемент", "элемента", "элементов")}`;
      const back = document.createElement("button");
      back.type = "button";
      back.className = "btn small";
      back.textContent = "Вернуть";
      back.onclick = () => changeRules((a) => a[h] && (a[h].rules = []));
      row.append(name, back);
      return row;
    })
  );
}

async function renderKeys() {
  const names = { "toggle-controls": "Спрятать или показать", "pick-element": "Указать лишнее" };
  const commands = (await chrome.commands.getAll()).filter((c) => names[c.name]);
  $("keys").replaceChildren(
    ...commands.map((c) => {
      const row = document.createElement("div");
      row.className = "key";
      const combo = document.createElement("span");
      combo.className = "combo";
      const parts = c.shortcut ? c.shortcut.split("+") : ["не назначено"];
      combo.append(...parts.map((p) => Object.assign(document.createElement("kbd"), { textContent: p })));
      row.append(names[c.name], combo);
      return row;
    })
  );
}

$("enabled").onchange = (e) => chrome.storage.sync.set({ enabled: e.target.checked });
$("embeds").onchange = (e) => chrome.storage.sync.set({ embeds: e.target.checked });
$("onSite").onchange = (e) => {
  const paused = !e.target.checked;
  void changeRules((a) => (a[host] = { rules: [], ...a[host], paused }));
};
$("pick").onclick = async () => {
  try {
    await chrome.tabs.sendMessage(tab.id, { type: "aph:pick" });
    window.close();
  } catch (e) {
    // страница открыта раньше, чем установлено или обновлено расширение
    $("pickHint").textContent = "Страница открыта до обновления расширения";
    $("pick").hidden = true;
    $("reload").hidden = false;
  }
};
$("reload").onclick = async () => {
  await chrome.tabs.reload(tab.id);
  window.close();
};
chrome.storage.onChanged.addListener(() => void render());

(async () => {
  $("version").textContent = `Версия ${chrome.runtime.getManifest().version}`;
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    const u = new URL(tab.url);
    if (/^https?:$/.test(u.protocol)) host = u.hostname;
  } catch (e) {
    /* служебная страница */
  }
  await Promise.all([render(), renderKeys()]);
})();
