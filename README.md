# 🎬 AllPlay Hider

[![Version](https://img.shields.io/badge/version-1.0-green)](https://github.com/ShurikPozd/AllPlay-Hider)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

> Chrome-расширение для скрытия элементов управления плееров AllPlay и VK Video (Дзен)

## ✨ Возможности

- 🎯 **Скрывает кнопки пропуска заставки** (AllPlay)
- 🎮 **Скрывает панель управления** плеера AllPlay
- ▶️ **Скрывает оверлейную кнопку Play**
- 🆕 **Поддержка VK Video (Дзен)** — скрывает панель управления
- 🔄 **Работает на динамически подгружаемых страницах** (MutationObserver)
- 🎨 **Простой интерфейс** — вкл/выкл одним переключателем
- 💾 **Сохраняет состояние** в chrome.storage

## 🎯 Для каких сайтов работает

- Сайты с плеером **AllPlay** (например, онлайн-кинотеатры)
- **VK Video** (видеоплеер Дзен/VK)
- Работает на **всех URL** (`<all_urls>`)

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
3. Расширение запомнит ваше состояние

## 🏗 Структура проекта

```
AllPlay-Hider/
├── manifest.json        # Конфигурация расширения (Manifest V3)
├── background.js        # Service Worker (фоновый скрипт)
├── content.js           # Основной скрипт для работы с DOM
├── popup.html           # Интерфейс попапа
├── popup.js             # Логика попапа
├── styles.css           # Стили для попапа
├── icon.png             # Иконка расширения (16x16, 48x48, 128x128)
├── media/
│   └── video.gif        # Демонстрационная гифка
├── README.md            # Этот файл
├── LICENSE              # Лицензия MIT
└── .gitignore           # Игнорируемые файлы
```

## 🔧 Технические детали

### Селекторы

| Элемент | Селектор |
|---------|----------|
| Кнопка пропуска заставки | `button.allplay__skip.allplay__skip--intro` |
| Кнопка пропуска титров | `button.allplay__skip.allplay__skip--credits` |
| Панель управления | `div.allplay__controls` |
| Оверлейная кнопка Play | `button.allplay__control.allplay__control--overlaid` |
| Панель управления VK Video | `div[class*="video-embed--video-controls__videoControls"]` |

### Технологии

- **Manifest V3** — современная архитектура расширений Chrome
- **Chrome Storage API** — сохранение состояния
- **MutationObserver** — отслеживание динамических изменений
- **Vanilla JS** — чистый JavaScript без зависимостей

## 🐛 Известные проблемы

- **VK Video**: элементы управления находятся внутри iframe с другим origin, что ограничивает прямое манипулирование DOM. Расширение использует `all_frames: true` для работы внутри iframe.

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
- [ ] Публикация в Chrome Web Store
- [ ] Добавить поддержку других плееров
- [ ] Настройка селекторов через интерфейс
- [ ] Добавить горячие клавиши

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
