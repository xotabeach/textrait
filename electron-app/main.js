const { app, BrowserWindow, Tray, Menu, ipcMain, dialog, screen, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { loadConfig, saveConfig } = require('./config');

let config = null;
let wallpaperWindow = null;
let settingsWindow = null;
let tray = null;
let wallpaperAttached = false;

// electron-as-wallpaper — Windows-only нативный модуль (Rust), не входит в
// обычные dependencies (см. README): npm install здесь на Windows-машине,
// иначе постоянно ломался бы npm install на других ОС. Подключаем лениво и
// только если реально нужно.
function getWallpaperLib() {
    if (process.platform !== 'win32') return null;
    try {
        return require('electron-as-wallpaper');
    } catch {
        return null;
    }
}

function iconPath() {
    return path.join(__dirname, 'build', 'icon.png');
}

function trayIconPath() {
    // На macOS иконка трея должна быть прозрачной (шаблонная — только чёрный
    // силуэт), иначе сплошной чёрный квадрат сливается с тёмным меню-баром.
    // На остальных ОС такого понятия нет — используем обычную app-иконку.
    if (process.platform === 'darwin') {
        return path.join(__dirname, 'build', 'trayTemplate.png');
    }
    return iconPath();
}

function createWallpaperWindow() {
    const display = screen.getPrimaryDisplay();
    const { x, y, width, height } = display.bounds;

    wallpaperWindow = new BrowserWindow({
        x, y, width, height,
        frame: false,
        skipTaskbar: true,
        resizable: false,
        movable: false,
        fullscreenable: false,
        backgroundColor: '#000000',
        webPreferences: {
            preload: path.join(__dirname, 'preload-wallpaper.js'),
            contextIsolation: true,
            nodeIntegration: false,
        },
    });

    wallpaperWindow.setMenuBarVisibility(false);
    wallpaperWindow.loadFile(path.join(__dirname, '..', 'index.html'));

    wallpaperWindow.webContents.on('did-finish-load', () => {
        pushConfigToWallpaper(true);
    });

    wallpaperWindow.on('closed', () => {
        wallpaperWindow = null;
    });
}

// includeImage=true перечитывает файл картинки с диска и пересылает его байты —
// это дорого (диск + decode GIF на стороне рендерера), поэтому шлём картинку
// только при первой загрузке окна и когда файл реально сменили (pick-file).
// Обычные изменения настроек (строки/скорость/режим/цвета) картинку не трогают.
function pushConfigToWallpaper(includeImage = false) {
    if (!wallpaperWindow) return;

    let image = null;
    if (includeImage && config.imagePath) {
        try {
            const bytes = fs.readFileSync(config.imagePath);
            image = { name: path.basename(config.imagePath), bytes: new Uint8Array(bytes) };
        } catch {
            // Файл пропал/недоступен — едем дальше без картинки, не роняем окно.
        }
    }

    wallpaperWindow.webContents.send('config-updated', {
        text: config.text,
        rows: config.rows,
        speed: config.speed,
        fit: config.fit,
        canvasBg: config.canvasBg,
        imageBg: config.imageBg,
        offsetY: config.offsetY,
        image,
    });
}

function createSettingsWindow() {
    if (settingsWindow) {
        settingsWindow.show();
        settingsWindow.focus();
        return;
    }

    settingsWindow = new BrowserWindow({
        width: 340,
        height: 460,
        resizable: false,
        title: 'Настройки обоев',
        icon: iconPath(),
        webPreferences: {
            preload: path.join(__dirname, 'preload-settings.js'),
            contextIsolation: true,
            nodeIntegration: false,
        },
    });

    settingsWindow.setMenuBarVisibility(false);
    settingsWindow.loadFile(path.join(__dirname, 'settings.html'));

    settingsWindow.on('closed', () => {
        settingsWindow = null;
    });
}

function wallpaperState() {
    if (process.platform !== 'win32') {
        return { supported: false, attached: false, reason: 'Приклеивание за иконки рабочего стола пока реализовано только для Windows.' };
    }
    if (!getWallpaperLib()) {
        return { supported: false, attached: false, reason: 'Модуль electron-as-wallpaper не установлен (см. README → раздел про Windows).' };
    }
    return { supported: true, attached: wallpaperAttached };
}

function attachWallpaper() {
    const lib = getWallpaperLib();
    if (!lib || !wallpaperWindow) return;
    lib.attach(wallpaperWindow, {});
    wallpaperAttached = true;
}

function detachWallpaper() {
    const lib = getWallpaperLib();
    if (!lib || !wallpaperWindow) return;
    lib.detach(wallpaperWindow);
    wallpaperAttached = false;
}

function buildTrayMenu() {
    return Menu.buildFromTemplate([
        { label: 'Настройки…', click: createSettingsWindow },
        { type: 'separator' },
        { label: 'Выход', click: () => app.quit() },
    ]);
}

ipcMain.handle('settings:get', () => config);

// Color picker шлёт 'input' на каждое малейшее движение — при перетаскивании
// это десятки событий в секунду. Применяем настройку (пуш в окно обоев) сразу,
// а запись на диск откладываем, чтобы не долбить файловую систему на каждый тик.
let saveConfigTimer = null;
function scheduleSaveConfig() {
    clearTimeout(saveConfigTimer);
    saveConfigTimer = setTimeout(() => saveConfig(config), 300);
}

ipcMain.on('settings:update', (_event, partial) => {
    config = { ...config, ...partial };
    scheduleSaveConfig();
    // Шлём именно partial, а не весь конфиг — иначе рендерер видит "fit" в
    // каждом пуше (он всегда есть в полном конфиге) и заново перестраивает
    // pixelData даже когда поменялись только строки или цвет фона обоев.
    if (wallpaperWindow) wallpaperWindow.webContents.send('config-updated', partial);
});

ipcMain.handle('settings:pick-file', async () => {
    const result = await dialog.showOpenDialog(settingsWindow, {
        title: 'Выбрать картинку или GIF',
        filters: [{ name: 'Изображения', extensions: ['png', 'jpg', 'jpeg', 'gif'] }],
        properties: ['openFile'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;

    const filePath = result.filePaths[0];
    config = { ...config, imagePath: filePath };
    saveConfig(config);
    pushConfigToWallpaper(true);
    return { path: filePath };
});

ipcMain.handle('settings:wallpaper-state', () => wallpaperState());

ipcMain.handle('settings:toggle-wallpaper', () => {
    if (wallpaperAttached) {
        detachWallpaper();
    } else {
        attachWallpaper();
    }
    return wallpaperState();
});

app.whenReady().then(() => {
    config = loadConfig();

    createWallpaperWindow();
    createSettingsWindow();

    const trayImage = nativeImage.createFromPath(trayIconPath());
    if (process.platform === 'darwin') {
        trayImage.setTemplateImage(true);
    }
    tray = new Tray(process.platform === 'darwin' ? trayImage : trayImage.resize({ width: 16, height: 16 }));
    tray.setToolTip('textrait — живые обои');
    tray.setContextMenu(buildTrayMenu());
    tray.on('click', createSettingsWindow);

    if (process.platform === 'win32' && getWallpaperLib()) {
        wallpaperWindow.once('ready-to-show', attachWallpaper);
    }
});

// Без обработчика Electron сам завершит процесс, когда закроется последнее
// окно (например, окно настроек) — а окно обоев в этот момент может быть уже
// закрыто пользователем не через "Выход". Пустой обработчик отменяет это
// автозавершение: приложение живёт, пока не выбран пункт "Выход" в трее.
app.on('window-all-closed', () => {});

app.on('before-quit', () => {
    detachWallpaper();
});
