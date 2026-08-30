const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('settingsBridge', {
    getConfig: () => ipcRenderer.invoke('settings:get'),
    update: (partial) => ipcRenderer.send('settings:update', partial),
    pickFile: () => ipcRenderer.invoke('settings:pick-file'),
    getWallpaperState: () => ipcRenderer.invoke('settings:wallpaper-state'),
    toggleWallpaper: () => ipcRenderer.invoke('settings:toggle-wallpaper'),
});
