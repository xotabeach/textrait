const textInput = document.getElementById('text');
const rowsInput = document.getElementById('rows');
const speedInput = document.getElementById('speed');
const fitRadios = document.querySelectorAll('input[name="fit"]');
const pickFileBtn = document.getElementById('pickFileBtn');
const filePathEl = document.getElementById('filePath');
const wallpaperStatus = document.getElementById('wallpaperStatus');
const wallpaperToggleBtn = document.getElementById('wallpaperToggleBtn');
const wallpaperNote = document.getElementById('wallpaperNote');
const canvasBgInput = document.getElementById('canvasBg');
const autoImageBgInput = document.getElementById('autoImageBg');
const imageBgInput = document.getElementById('imageBg');
const offsetYInput = document.getElementById('offsetY');
const offsetYValue = document.getElementById('offsetYValue');

async function init() {
    const config = await window.settingsBridge.getConfig();
    textInput.value = config.text;
    rowsInput.value = config.rows;
    speedInput.value = config.speed;
    for (const radio of fitRadios) {
        radio.checked = radio.value === config.fit;
    }
    filePathEl.textContent = config.imagePath
        ? config.imagePath
        : 'Файл не выбран — используется картинка по умолчанию';

    canvasBgInput.value = config.canvasBg;
    autoImageBgInput.checked = !config.imageBg;
    imageBgInput.value = config.imageBg || '#ffffff';
    imageBgInput.disabled = !config.imageBg;
    offsetYInput.value = config.offsetY;
    offsetYValue.textContent = config.offsetY;

    const state = await window.settingsBridge.getWallpaperState();
    renderWallpaperState(state);
}

function renderWallpaperState(state) {
    if (!state.supported) {
        wallpaperStatus.textContent = 'Недоступно на этой ОС';
        wallpaperToggleBtn.disabled = true;
        wallpaperNote.textContent = state.reason || 'Приклеивание за иконки рабочего стола пока реализовано только для Windows.';
        return;
    }
    wallpaperStatus.textContent = state.attached ? 'Приклеены за иконки' : 'Обычное окно';
    wallpaperToggleBtn.disabled = false;
    wallpaperNote.textContent = '';
}

textInput.addEventListener('input', () => {
    const value = textInput.value.trim();
    if (value) window.settingsBridge.update({ text: value });
});

rowsInput.addEventListener('input', () => {
    const value = parseInt(rowsInput.value, 10);
    if (value > 0) window.settingsBridge.update({ rows: value });
});

speedInput.addEventListener('input', () => {
    const value = parseFloat(speedInput.value);
    if (!Number.isNaN(value)) window.settingsBridge.update({ speed: value });
});

for (const radio of fitRadios) {
    radio.addEventListener('change', () => {
        if (radio.checked) window.settingsBridge.update({ fit: radio.value });
    });
}

canvasBgInput.addEventListener('input', () => {
    window.settingsBridge.update({ canvasBg: canvasBgInput.value });
});

autoImageBgInput.addEventListener('change', () => {
    imageBgInput.disabled = autoImageBgInput.checked;
    const value = autoImageBgInput.checked ? null : imageBgInput.value;
    window.settingsBridge.update({ imageBg: value });
});

imageBgInput.addEventListener('input', () => {
    if (autoImageBgInput.checked) return;
    window.settingsBridge.update({ imageBg: imageBgInput.value });
});

offsetYInput.addEventListener('input', () => {
    const value = parseFloat(offsetYInput.value);
    offsetYValue.textContent = value;
    window.settingsBridge.update({ offsetY: value });
});

pickFileBtn.addEventListener('click', async () => {
    const result = await window.settingsBridge.pickFile();
    if (result) filePathEl.textContent = result.path;
});

wallpaperToggleBtn.addEventListener('click', async () => {
    const state = await window.settingsBridge.toggleWallpaper();
    renderWallpaperState(state);
});

init();
