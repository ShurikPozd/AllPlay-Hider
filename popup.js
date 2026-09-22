// popup.js — логика попапа AllPlay Hider
const $ = (s) => document.querySelector(s);
const HOST_KEY = 'aphRulesByHost';

const state = { enabled: false };

async function getTab() {
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    return (tabs && tabs[0]) || null;
  } catch (e) {
    return null;
  }
}

async function sendTab(tab, payload) {
  if (!tab || tab.id == null) return null;
  try {
    return await chrome.tabs.sendMessage(tab.id, payload);
  } catch (e) {
    return null;
  }
}

async function readRules() {
  try {
    const r = await chrome.storage.local.get([HOST_KEY]);
    return r[HOST_KEY] || {};
  } catch (e) {
    return {};
  }
}

function paint(enabled) {
  state.enabled = enabled;
  $('#toggle').checked = enabled;
  const st = $('#status');
  st.className = 'status ' + (enabled ? 'on' : 'off');
  $('#statusText').textContent = enabled ? 'Включено' : 'Выключено';
}

function renderRules(rules, tab) {
  const host = tab && tab.url ? new URL(tab.url).hostname : null;
  const list = $('#rulesList');
  const empty = $('#rulesEmpty');
  const total = $('#rulesTotal');
  list.innerHTML = '';

  const entries = Object.entries(rules).sort((a, b) => a[0].localeCompare(b[0]));
  if (!entries.length) {
    list.style.display = 'none';
    empty.style.display = '';
    total.textContent = '0';
    $('#hostHint').textContent = host ? 'глобально на всех сайтах' : '…';
    return;
  }
  list.style.display = '';
  empty.style.display = 'none';
  total.textContent = String(entries.reduce((n, [, r]) => n + r.rules.length, 0));
  $('#hostHint').textContent = 'глобально на всех сайтах';

  for (const [h, rec] of entries) {
    const li = document.createElement('li');
    li.className = 'rule' + (rec.paused ? ' paused' : '') + (h === host ? ' current' : '');

    const row = document.createElement('div');
    row.className = 'row';

    const info = document.createElement('div');
    info.className = 'row-text';
    const lbl = document.createElement('span');
    lbl.className = 'lbl';
    lbl.textContent = h;
    lbl.title = h;
    if (h === host) lbl.classList.add('cur');
    const cnt = document.createElement('span');
    cnt.className = 'hint';
    cnt.textContent = rec.paused
      ? 'приостановлено'
      : (rec.rules.length === 1 ? '1 элемент' : rec.rules.length + ' элементов');
    info.append(lbl, cnt);

    const acts = document.createElement('div');
    acts.className = 'acts';

    const pauseBtn = document.createElement('button');
    pauseBtn.className = 'icon-btn';
    pauseBtn.title = rec.paused ? 'Возобновить для этого сайта' : 'Приостановить для этого сайта';
    pauseBtn.textContent = rec.paused ? '▶' : '⏸';
    pauseBtn.addEventListener('click', () => {
      actOnTab('aph:toggleHostPause', { host: h, paused: !rec.paused });
      refresh();
    });

    const delBtn = document.createElement('button');
    delBtn.className = 'icon-btn del';
    delBtn.title = 'Скрыть элемент снова (снять правило)';
    delBtn.textContent = '✕';
    delBtn.addEventListener('click', () => {
      actOnTab('aph:removeHostRules', { host: h });
      refresh();
    });

    acts.append(pauseBtn, delBtn);
    row.append(info, acts);
    li.appendChild(row);
    list.appendChild(li);
  }
}

async function actOnTab(type, payload) {
  const tab = await getTab();
  if (tab) sendTab(tab, { type, ...payload });
}

async function refresh() {
  const tab = await getTab();
  const rules = await readRules();
  renderRules(rules, tab);

  const host = tab && tab.url ? new URL(tab.url).hostname : null;
  const siteRow = $('#siteRow');
  const siteToggle = $('#siteToggle');
  if (host) {
    siteRow.style.display = '';
    $('#siteHint').textContent = host;
    siteToggle.checked = !!(rules[host] && rules[host].paused);
  } else {
    siteRow.style.display = 'none';
    siteToggle.checked = false;
  }

  const st = await sendTab(tab, { type: 'aph:getState' });
  if (st) {
    paint(st.enabled);
  } else {
    try {
      const r = await chrome.storage.sync.get(['enabled']);
      paint(!!r.enabled);
    } catch (e) {
      paint(false);
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const toggle = $('#toggle');

  toggle.addEventListener('change', async () => {
    const on = toggle.checked;
    paint(on);
    try {
      await chrome.storage.sync.set({ enabled: on });
    } catch (e) {}
    const tab = await getTab();
    sendTab(tab, { type: 'aph:setEnabled', enabled: on });
  });

  $('#siteToggle').addEventListener('change', async () => {
    const tab = await getTab();
    const host = tab && tab.url ? new URL(tab.url).hostname : null;
    if (!host) {
      $('#siteToggle').checked = false;
      return;
    }
    const rules = await readRules();
    const paused = $('#siteToggle').checked;
    const rec = rules[host] || { paused: false, rules: [] };
    rec.paused = paused;
    if (paused || rec.rules.length) rules[host] = rec;
    else delete rules[host];
    try {
      await chrome.storage.local.set({ [HOST_KEY]: rules });
    } catch (e) {}
    sendTab(tab, { type: 'aph:toggleHostPause', host, paused });
    refresh();
  });

  $('#pickBtn').addEventListener('click', async () => {
    const tab = await getTab();
    await sendTab(tab, { type: 'aph:enterPick' });
    window.close();
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === 'aph:pickDone') refresh();
  });

  refresh();
});