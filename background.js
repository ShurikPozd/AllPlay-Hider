// Устанавливаем значение по умолчанию при установке расширения
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.sync.set({ enabled: false });
});