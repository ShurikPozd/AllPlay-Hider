// background.js — service worker

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.sync.set({ enabled: false });
});

chrome.commands.onCommand.addListener((command) => {
  if (command !== 'pick-element') return;
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs && tabs[0];
    if (!tab || tab.id == null) return;
    chrome.tabs.sendMessage(tab.id, { type: 'aph:enterPick' }, () => void chrome.runtime.lastError);
  });
});