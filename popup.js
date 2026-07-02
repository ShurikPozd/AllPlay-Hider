document.addEventListener('DOMContentLoaded', () => {
  const toggle = document.getElementById('toggle');
  const statusSpan = document.getElementById('status');

  // Загружаем текущее состояние
  chrome.storage.sync.get(['enabled'], (result) => {
    const isEnabled = result.enabled || false;
    toggle.checked = isEnabled;
    statusSpan.textContent = isEnabled ? 'Включено' : 'Выключено';
  });

  // Обработчик переключения
  toggle.addEventListener('change', () => {
    const isEnabled = toggle.checked;
    chrome.storage.sync.set({ enabled: isEnabled }, () => {
      statusSpan.textContent = isEnabled ? 'Включено' : 'Выключено';
      // Отправляем сообщение активной вкладке, чтобы применить изменения
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        chrome.tabs.sendMessage(tabs[0].id, { enabled: isEnabled });
      });
    });
  });
});