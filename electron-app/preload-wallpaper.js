const { contextBridge, ipcRenderer } = require('electron');

// script.js проверяет window.wallpaperBridge, чтобы понять, что запущен внутри
// Electron (а не в обычной вкладке браузера) — тогда прячет встроенную
// панель-шестерёнку и вместо неё слушает конфиг отсюда.
contextBridge.exposeInMainWorld('wallpaperBridge', {
    onConfigUpdate: (callback) => {
        ipcRenderer.on('config-updated', (_event, config) => callback(config));
    },
});
