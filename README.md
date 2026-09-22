# 🎬 AllPlay Hider

[![Version](https://img.shields.io/badge/version-1.1-green)](https://github.com/ShurikPozd/AllPlay-Hider)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

> Chrome-расширение для скрытия элементов управления любых видеоплееров

## ✨ Возможности

- 🎯 **Автодетект плеера по `<video>`** — работает на любых сайтах, у любых плееров
- 📚 **Словарь известных плееров** — AllPlay, VK Video (Дзен), VideoJS, JWPlayer, YouTube embed, Vimeo, Kaltura распознаются мгновенно
- 🎬 **PlayerJS** — автоматическое скрытие интерфейса через пометку панелей (плеер использует DOM без классов, переживает перестройку); скрываются и мелкие фрагменты — метки времени, скип/реклама
- ▶️ **Скрывает всю панель управления** — кнопки, прогресс-бар, скип-кнопки, big-play оверлей
- 🖱 **Режим «указать элемент»** — кликнул по панели → расширение генерирует селектор и запоминает правило по домену
- 🔄 **Работает на динамически подгружаемых страницах** (MutationObserver)
- 🎨 **Красивый тёмный попап** с глобальным тумблером вкл/выкл
- 💾 **Сохраняет состояние** в chrome.storage

## 🎯 Для каких сайтов работает

- Сайты с плеером **AllPlay** (например, онлайн-кинотеатры)
- Сайты с плеером **PlayerJS** (например, otakujoy.fun и подобные — интерфейс скрывается автоматически, даже внутри кросс-доменного iframe)
- **VK Video** (видеоплеер Дзен/VK)
- **YouTube embed, Vimeo, VideoJS, JWPlayer, Kaltura** — из коробки
- Любой **кастомный плеер** — через режим «указать элемент»
- Работает на **всех URL** (`<all_urls>`, включая iframe)

## 📸 Демонстрация работы

![Демонстрация работы расширения](media/video.gif)

*На гифке показано: переключение тумблера в попапе и мгновенное скрытие/показ элементов управления плеера*

## 🛠 Установка

1. **Скачайте** этот репозиторий:
   ```bash
   git clone https://github.com/ShurikPozd/AllPlay-Hider.git
   ```

2. Откройте Chrome и перейдите на страницу расширений:
   ```
   chrome://extensions/
   ```

3. Включите **"Режим разработчика"** (переключатель в правом верхнем углу)

4. Нажмите **"Загрузить распакованное расширение"**

5. Выберите папку с расширением (`AllPlay-Hider`)

6. Готово! 🎉 Иконка появится в панели расширений

## 🎮 Как использовать

1. Нажмите на иконку расширения в панели Chrome
2. Переключите тумблер:
   - **Включено** — элементы управления скрыты
   - **Выключено** — элементы управления видны
3. На незнакомом плеере нажмите **«Указать элемент»** (или `Ctrl+Shift+H`), кликните по панели и подтвердите — правило сохранится для этого сайта (`Esc` — закрыть диалог, `Esc` — выйти из режима)
4. В попапе можно приостановить или удалить правила любого сайта
5. Расширение запомнит ваше состояние

## 🏗 Структура проекта

```
AllPlay-Hider/
├── manifest.json        # Конфигурация расширения (Manifest V3) + хоткей
├── background.js        # Service Worker (фоновый скрипт, хоткей пикера)
├── content.js           # Автодетект плеера + режим «указать элемент»
├── selection.js         # Генератор стабильных CSS-селекторов
├── popup.html           # Интерфейс попапа
├── popup.js             # Логика попапа
├── styles.css           # Стили попапа
├── icon.png             # Иконка расширения (16x16, 48x48, 128x128)
├── media/
│   └── video.gif        # Демонстрационная гифка
├── README.md            # Этот файл
├── LICENSE              # Лицензия MIT
└── .gitignore           # Игнорируемые файлы
```

## 🔧 Технические детали

### Детект плеера

1. **Словарь известных плееров** — статическая таблица сильных селекторов с `!important`
2. **Универсальный детект** — поиск `<video>`, подъём к контейнеру плеера (по наличию активной панели внутри, не к огромному разделу страницы), поиск панели по геометрии
   (нижняя широкая полоса, зона плеера, интерактивные элементы/слайдеры)
3. **PlayerJS** — плеер строит интерфейс из `<pjsdiv>` без классов, и DOM постоянно мутирует, поэтому панели помечаются атрибутом `data-aph-hide`
   и скрываются правилом `[data-aph-hide]{display:none !important}` (переживает перестройку DOM; при паузе правил сайта показывается заново);
   дополнительный проход по мелким фрагментам прячет метки времени, иконки и скип/рекламные элементы
4. **Режим «указать элемент»** — генератор стабильного селектора (`selection.js`) + правило по домену в `storage.local`;
   если ни один «красивый» селектор (id/классы/nth-path) не уникален, применяется гарантированный путь от `<html>`

### Селекторы классических плееров

| Плеер | Селектор |
|--------|----------|
| AllPlay | `div.allplay__controls`, `button.allplay__skip--intro` |
| VK Video | `div[class*="video-embed--video-controls__videoControls"]` |
| VideoJS | `.vjs-control-bar`, `.vjs-big-play-button` |
| JWPlayer | `.jw-controlbar`, `.jw-controls` |
| YouTube embed | `.ytp-chrome-bottom`, `.ytp-gradient-bottom` |
| Vimeo | `.vp-controls-wrap`, `.vp-play-control` |
| Kaltura | `.kaltura-player .controls` |
| PlayerJS | авто-детект по геометрии `#playerjs` + пометка `data-aph-hide` |

### Технологии

- **Manifest V3** — современная архитектура расширений Chrome
- **Chrome Storage API** — глобальное состояние (`sync`) и правила по доменам (`local`)
- **MutationObserver** — отслеживание динамических изменений (дебаунс 400 мс)
- **CSS-инъекция** — правила применяются через `<style>` с `!important`, переживают ре-рендерлы
- **Vanilla JS** — чистый JavaScript без зависимостей

## 🐛 Известные проблемы

- **VK Video**: элементы управления внутри iframe с другим origin — обрабатывается через `all_frames: true`
- **PlayerJS**: позиционные селекторы ненадёжны (плеер мутирует DOM) — используется пометка элементов атрибутом; ручное правило через «указать элемент» тоже даёт рабочий селектор (фолбэк-путь от `<html>`)
- **Тёмный DOM**: closed shadow roots не пробиваются — для таких плееров используйте режим «указать элемент»
- **Попап** не открывает страницу расширений на `chrome://` — там контент-скрипт не выполняется

## ✅ Проверено на реальных сайтах

| Сайт | Плеер | Результат |
|------|-------|-----------|
| otakujoy.fun/tv-serialy/... | PlayerJS (iframe animejoya.ru) | интерфейс скрыт, видео на месте |
| player.vimeo.com | Vimeo | скрыт `.vp-controls`, `[data-control-bar]` |
| videojs.org | VideoJS | скрыт `div.video-controls` |
| www.jwplayer.com | JWPlayer | скрыт `.jw-controlbar`, `.jw-display-container` и др. |
| www.youtube.com | YouTube | скрыт `.ytp-chrome-bottom`, градиенты, контролы |
| www.w3schools.com/html/html5_video.asp | нативный HTML5 | атрибут `controls` убран с `<video>` |

## 🔄 Альтернативные решения

### Для VK Video (если расширение не работает)

Используйте **Tampermonkey скрипт**:

```javascript
// ==UserScript==
// @name         VK Video Hider
// @namespace    http://tampermonkey.net/
// @version      1.0
// @description  Hide VK video controls
// @author       ShurikPozd
// @match        https://vk.com/*
// @match        https://dzen.ru/*
// @grant        none
// ==/UserScript==

(function() {
    'use strict';
    const style = document.createElement('style');
    style.textContent = `
        div[class*="video-embed--video-controls__videoControls"] {
            display: none !important;
        }
    `;
    document.head.appendChild(style);
})();
```

## 📝 TODO

- [x] Базовая функциональность (AllPlay)
- [x] Поддержка VK Video (Дзен)
- [x] Сохранение состояния
- [x] MutationObserver
- [x] Автодетект плеера по `<video>` для любых сайтов
- [x] Словарь известных плееров (VideoJS, JWPlayer, YouTube, Vimeo, Kaltura)
- [x] Режим «указать элемент» с правилами по доменам
- [x] Горячие клавиши (Ctrl+Shift+H)
- [ ] Публикация в Chrome Web Store

## 🤝 Вклад в проект

1. Форкните репозиторий
2. Создайте ветку (`git checkout -b feature/AmazingFeature`)
3. Зафиксируйте изменения (`git commit -m 'Add some AmazingFeature'`)
4. Запушьте ветку (`git push origin feature/AmazingFeature`)
5. Откройте Pull Request

## 📄 Лицензия

Распространяется под лицензией **MIT**. Подробности в файле [LICENSE](LICENSE).

## 📬 Контакты

- GitHub: [ShurikPozd](https://github.com/ShurikPozd)
- Telegram: [@ShurikPozd](https://t.me/ShurikPozd)
- По вопросам и предложениям – пишите!

## ⭐ Поддержка

Если расширение вам понравилось, поставьте ⭐ на GitHub!
