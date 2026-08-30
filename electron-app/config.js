const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const DEFAULTS = {
    text: 'MIKU',
    rows: 25,
    fit: 'crop',
    speed: 0.15,
    imagePath: null,
    canvasBg: '#000000',
    imageBg: null, // null = определять автоматически по углам картинки
    offsetY: 0, // ручное смещение картинки по вертикали, в строках сетки
};

const configPath = () => path.join(app.getPath('userData'), 'settings.json');

function loadConfig() {
    try {
        const raw = fs.readFileSync(configPath(), 'utf8');
        return { ...DEFAULTS, ...JSON.parse(raw) };
    } catch {
        return { ...DEFAULTS };
    }
}

function saveConfig(config) {
    fs.mkdirSync(path.dirname(configPath()), { recursive: true });
    fs.writeFileSync(configPath(), JSON.stringify(config, null, 2));
}

module.exports = { loadConfig, saveConfig, DEFAULTS };
