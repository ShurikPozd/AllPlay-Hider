// Фон: горячие клавиши, вид значка и перезапуск при новой версии в папке.
const RULES_KEY = "aphRulesByHost";

// Только при первой установке: раньше настройка сбрасывалась при каждом обновлении
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  // настройка синхронизируется: на втором компьютере она уже может быть
  if (reason === "install" && (await chrome.storage.sync.get("enabled")).enabled === undefined) await chrome.storage.sync.set({ enabled: true });
  void paintIcon();
});
chrome.runtime.onStartup.addListener(() => void paintIcon());

const isOn = async () => Boolean((await chrome.storage.sync.get("enabled")).enabled);

// выключено — на значке «выкл», чтобы не гадать, почему управление видно
async function paintIcon() {
  const on = await isOn();
  await chrome.action.setBadgeBackgroundColor({ color: "#5c5c64" });
  await chrome.action.setBadgeTextColor({ color: "#ffffff" });
  await chrome.action.setBadgeText({ text: on ? "" : "выкл" });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "sync" && changes.enabled) void paintIcon();
});

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command === "toggle-controls") {
    // сайт в исключениях — клавиша снимает исключение, иначе она «не работала» бы
    const host = tab?.url && new URL(tab.url).hostname;
    const all = (await chrome.storage.local.get(RULES_KEY))[RULES_KEY] || {};
    if (host && all[host]?.paused) {
      all[host].paused = false;
      if (!all[host].rules?.length) delete all[host];
      await chrome.storage.sync.set({ enabled: true });
      await chrome.storage.local.set({ [RULES_KEY]: all });
    } else await chrome.storage.sync.set({ enabled: !(await isOn()) });
  } else if (command === "pick-element" && tab?.id != null) chrome.tabs.sendMessage(tab.id, { type: "aph:pick" }).catch(() => {});
});

chrome.runtime.onMessage.addListener((m, sender) => {
  // фреймы одной вкладки друг друга не видят — передаём через фон
  if (["aph:pickEnd", "aph:ad"].includes(m?.type) && sender.tab) chrome.tabs.sendMessage(sender.tab.id, m).catch(() => {});
});

// Распакованное расширение перезапускается само, когда в manifest.json на диске другая версия
// (как «Сборщик вкладок» и «Сводка комментариев YouTube»)
async function devAutoReload() {
  try {
    const self = await chrome.management.getSelf();
    if (self.installType !== "development") return chrome.alarms.clear("dev-reload");
    if (!(await chrome.alarms.get("dev-reload"))) chrome.alarms.create("dev-reload", { periodInMinutes: 0.5 });
    const disk = await (await fetch(chrome.runtime.getURL("manifest.json"), { cache: "no-store" })).json();
    if (disk?.version && disk.version !== chrome.runtime.getManifest().version) chrome.runtime.reload();
  } catch (e) {
    /* файл в процессе записи — проверим в следующий раз */
  }
}
chrome.alarms.onAlarm.addListener((a) => a.name === "dev-reload" && void devAutoReload());
void devAutoReload();
