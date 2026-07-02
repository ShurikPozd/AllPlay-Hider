console.log('[AllPlay Hider] content.js loaded');

// Селекторы элементов для скрытия (AllPlay)
const SKIP_INTRO_SELECTOR = 'button.allplay__skip.allplay__skip--intro';
const SKIP_CREDITS_SELECTOR = 'button.allplay__skip.allplay__skip--credits';
const CONTROLS_SELECTOR = 'div.allplay__controls';
const OVERLAY_PLAY_SELECTOR = 'button.allplay__control.allplay__control--overlaid, button.allplay__control[data-allplay="play"]';

// Селектор для VK Video (Дзен) – основной контейнер управления
const VK_CONTROLS_SELECTOR = 'div[class*="video-embed--video-controls__videoControls"]';

function applyHideState(enabled) {
  console.log('[AllPlay Hider] applyHideState called, enabled =', enabled);

  // AllPlay элементы
  const skipIntro = document.querySelector(SKIP_INTRO_SELECTOR);
  const skipCredits = document.querySelector(SKIP_CREDITS_SELECTOR);
  const controls = document.querySelector(CONTROLS_SELECTOR);
  const overlayButtons = document.querySelectorAll(OVERLAY_PLAY_SELECTOR);

  // VK Video элементы (их может быть несколько на странице)
  const vkControls = document.querySelectorAll(VK_CONTROLS_SELECTOR);

  console.log('[AllPlay Hider] found skipIntro:', skipIntro);
  console.log('[AllPlay Hider] found skipCredits:', skipCredits);
  console.log('[AllPlay Hider] found controls:', controls);
  console.log('[AllPlay Hider] found overlayButtons count:', overlayButtons.length);
  console.log('[AllPlay Hider] found vkControls count:', vkControls.length);

  if (enabled) {
    // Скрываем AllPlay
    if (skipIntro) skipIntro.style.display = 'none';
    if (skipCredits) skipCredits.style.display = 'none';
    if (controls) controls.style.display = 'none';
    overlayButtons.forEach(btn => btn.style.display = 'none');

    // Скрываем VK Video
    vkControls.forEach(el => el.style.display = 'none');
  } else {
    // Показываем AllPlay
    if (skipIntro) skipIntro.style.display = '';
    if (skipCredits) skipCredits.style.display = '';
    if (controls) controls.style.display = '';
    overlayButtons.forEach(btn => btn.style.display = '');

    // Показываем VK Video
    vkControls.forEach(el => el.style.display = '');
  }
}

// Слушаем сообщения от popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request && request.hasOwnProperty('enabled')) {
    applyHideState(request.enabled);
  }
});

// При загрузке страницы применяем сохранённое состояние
chrome.storage.sync.get(['enabled'], (result) => {
  const isEnabled = result.enabled || false;
  applyHideState(isEnabled);
});

// Наблюдатель за динамическими изменениями (если плеер подгружается позже)
const observer = new MutationObserver(() => {
  chrome.storage.sync.get(['enabled'], (result) => {
    applyHideState(result.enabled || false);
  });
});
observer.observe(document.body, { childList: true, subtree: true });