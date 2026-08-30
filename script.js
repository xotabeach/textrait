// Текст, высоту, путь к картинке и т.д. можно переопределить через параметры в URL
// (так их передают лаунчеры run_mac.command / run_windows.bat своими аргументами).
const params = new URLSearchParams(location.search);

// Путь к картинке или GIF — ?image=имя_файла.gif. По умолчанию miku.png. GIF
// определяется по расширению .gif в этом же имени.
const IMAGE_SRC = params.get('image') || 'miku.png';

// Фиксированный масштаб символа в пикселях — это и есть "разрешение". Не зависит
// ни от размера окна, ни от количества строк: буквы всегда одного размера.
const CHAR_PX = 13;
const DARK_THRESHOLD = 40;
const BG_COLOR_THRESHOLD = 40;

// let, а не const — можно менять на лету через панель настроек.
let customText = (params.get('text') || 'MIKU').trim().toUpperCase();
let textPattern = `${customText} `;

// Сколько строк максимум показываем по высоте. Если по CHAR_PX влезает больше —
// лишнее не рисуется, а остаётся чёрным полем сверху и снизу (блок центрируется).
// let, а не const — можно менять на лету через панель настроек.
let MAX_ROWS = parseInt(params.get('rows'), 10) || 25;

// Три режима вписывания картинки в сетку:
// 'crop' (по умолчанию) — всегда на всю ширину экрана, лишнее по высоте обрезается.
// 'fit'  — картинка целиком под доступную высоту (rows), без обрезки; ширина может
//          выйти за пределы экрана у широких картинок (это ожидаемо).
// 'fill' — как Fill в Figma: всегда заполняет весь кадр без чёрных полей, обрезается
//          та сторона, которая лишняя при данных пропорциях (сочетание crop и fit).
let FIT_MODE = (params.get('fit') || 'crop').toLowerCase();

// Ручное смещение картинки по вертикали (в строках сетки, может быть дробным
// и отрицательным) — сдвигает картинку вверх/вниз от её обычной позиции для
// текущего FIT_MODE. ?offsetY=2.5 — сдвинуть на 2.5 строки вниз.
let verticalOffset = parseFloat(params.get('offsetY')) || 0;
let offset = 0;
let speed = parseFloat(params.get('speed')) || 0.15;

function normalizeHex(value) {
    if (!value) return null;
    const hex = value.startsWith('#') ? value : `#${value}`;
    return /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : null;
}

function hexToRgb(hex) {
    const normalized = normalizeHex(hex);
    if (!normalized) return null;
    const int = parseInt(normalized.slice(1), 16);
    return { r: (int >> 16) & 255, g: (int >> 8) & 255, b: int & 255 };
}

function rgbToHex({ r, g, b }) {
    const toHex = (n) => Math.round(n).toString(16).padStart(2, '0');
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

// Цвет фона обоев (за буквами, там где cell.mode === 'hidden'/'empty') — по
// умолчанию чёрный, можно переопределить через ?canvasBg=112233 или панель.
let canvasBgColor = normalizeHex(params.get('canvasBg')) || '#000000';

// Цвет для распознавания фона картинки (см. buildPixelData/BG_COLOR_THRESHOLD)
// по умолчанию берётся автоматически по углам картинки (sampleBackgroundColor).
// ?imageBg=ffffff — задать вручную вместо авто-определения; null — авто.
let manualBgColorHex = normalizeHex(params.get('imageBg'));
let autoBackgroundColor = null;

const canvas = document.getElementById('wallpaper');
const ctx = canvas.getContext('2d');

let pixelData = null;
let rows = 0;
let cols = 0;
let fontSize = 0;
let charWidth = 0;
let charHeight = 0;
let rowOffsetPx = 0;
let dpr = 1;
let cssWidth = 0;
let cssHeight = 0;
let sourceImage = null;
let backgroundColor = null;

// sourceImage бывает либо <img> (обычные PNG/JPG), либо служебный <canvas>
// с текущим кадром GIF — у них по-разному хранится истинное разрешение.
function getSourceSize(source) {
    if (source instanceof HTMLCanvasElement) {
        return { w: source.width, h: source.height };
    }
    return { w: source.naturalWidth, h: source.naturalHeight };
}

// Берёт цвет фона из углов картинки (для JPG/непрозрачных PNG без альфы),
// чтобы можно было вырезать силуэт даже без прозрачности.
function sampleBackgroundColor(image) {
    const { w, h } = getSourceSize(image);

    const probe = document.createElement('canvas');
    probe.width = w;
    probe.height = h;
    const probeCtx = probe.getContext('2d');
    probeCtx.drawImage(image, 0, 0);

    const size = Math.max(4, Math.round(Math.min(w, h) * 0.03));
    const corners = [
        [0, 0],
        [w - size, 0],
        [0, h - size],
        [w - size, h - size],
    ];

    let r = 0, g = 0, b = 0, count = 0;
    for (const [x, y] of corners) {
        const { data } = probeCtx.getImageData(x, y, size, size);
        for (let i = 0; i < data.length; i += 4) {
            r += data[i];
            g += data[i + 1];
            b += data[i + 2];
            count++;
        }
    }
    return { r: r / count, g: g / count, b: b / count };
}

function measureFont() {
    fontSize = CHAR_PX;
    ctx.font = `bold ${fontSize}px 'Courier New', Courier, monospace`;
    charWidth = ctx.measureText('M').width;
    charHeight = fontSize * 0.9;
}

// Вписывает картинку в сетку rows x cols целиком, без обрезки (object-fit: contain).
// Всё, что не попало в кадр картинки, остаётся абсолютно чёрным — режим 'empty',
// в draw() он не рисуется.
function buildPixelData() {
    const off = document.createElement('canvas');
    off.width = cols;
    off.height = rows;
    const offCtx = off.getContext('2d');

    const { w: naturalWidth, h: naturalHeight } = getSourceSize(sourceImage);
    const imgRatio = naturalWidth / naturalHeight;

    let dw, dh, dx, dy;
    if (FIT_MODE === 'fit') {
        // Эксперимент: масштаб под доступную высоту целиком, без обрезки —
        // ширина при этом может выйти за пределы экрана у широких картинок.
        dh = rows;
        dw = rows * imgRatio;
        dx = (cols - dw) / 2;
        dy = 0;
    } else if (FIT_MODE === 'fill') {
        // Как Fill в Figma (object-fit: cover): картинка ВСЕГДА заполняет весь
        // доступный кадр без чёрных полей — обрезается та сторона (ширина или
        // высота), которая "лишняя" при данных пропорциях картинки и экрана.
        const gridRatio = cols / rows;
        if (imgRatio > gridRatio) {
            dh = rows;
            dw = rows * imgRatio;
        } else {
            dw = cols;
            dh = cols / imgRatio;
        }
        dx = (cols - dw) / 2;
        dy = (rows - dh) / 2;
    } else if (FIT_MODE === 'stretch') {
        // Заполняет ровно всю сетку (cols x rows) без обрезки и без чёрных
        // полей — ширина и высота обе фиксированы, картинка растягивается,
        // не сохраняя пропорции (в отличие от fit/fill/crop).
        dw = cols;
        dh = rows;
        dx = 0;
        dy = 0;
    } else {
        // По умолчанию (crop): всегда на всю ширину — по вертикали центрируем
        // в пределах rows (лишнее сверху/снизу обрежется, canvas клипует сам).
        dw = cols;
        dh = cols / imgRatio;
        dx = 0;
        dy = (rows - dh) / 2;
    }

    dy += verticalOffset;

    offCtx.drawImage(sourceImage, 0, 0, naturalWidth, naturalHeight, dx, dy, dw, dh);
    const { data } = offCtx.getImageData(0, 0, cols, rows);

    const grid = [];
    for (let r = 0; r < rows; r++) {
        const row = [];
        for (let c = 0; c < cols; c++) {
            const insideImage = c >= dx && c < dx + dw && r >= dy && r < dy + dh;
            if (!insideImage) {
                // В 'fit' картинка по высоте вписана в rows (dh = rows), так что
                // по вертикали пустот обычно не бывает — только слева/справа
                // (кроме случая ручного verticalOffset, тогда сверху/снизу
                // просто обрежется, как в остальных режимах). Вместо плоской
                // чёрной дыры по бокам тянем цвет с ближайшего края картинки
                // на этой же строке — получается "растянутый" фон, как в Spotify.
                if (FIT_MODE === 'fit') {
                    const edgeX = Math.min(Math.max(
                        c < dx ? Math.round(dx) : Math.round(dx + dw - 1),
                        0,
                    ), cols - 1);
                    const edgeI = (r * cols + edgeX) * 4;
                    const edgeAlpha = data[edgeI + 3];
                    if (edgeAlpha > 20) {
                        row.push({ r: data[edgeI], g: data[edgeI + 1], b: data[edgeI + 2], mode: 'colored' });
                        continue;
                    }
                }
                row.push({ r: 0, g: 0, b: 0, mode: 'empty' });
                continue;
            }

            const i = (r * cols + c) * 4;
            const red = data[i];
            const green = data[i + 1];
            const blue = data[i + 2];
            const alpha = data[i + 3];
            const brightness = (red + green + blue) / 3;

            // Настоящая прозрачность PNG (alpha низкий) — чёрный, без текста.
            // Белый фоновый текст только там, где мы это ЗНАЕМ наверняка: пиксель
            // непрозрачный и по цвету похож на определённый фон картинки (для
            // JPG/картинок без альфы, см. sampleBackgroundColor).
            let mode = 'empty';
            if (alpha > 20) {
                const bgDistance = Math.abs(red - backgroundColor.r)
                    + Math.abs(green - backgroundColor.g)
                    + Math.abs(blue - backgroundColor.b);

                if (bgDistance < BG_COLOR_THRESHOLD) {
                    mode = 'fill';
                } else if (brightness < DARK_THRESHOLD) {
                    mode = 'hidden';
                } else {
                    mode = 'colored';
                }
            }

            row.push({ r: red, g: green, b: blue, mode });
        }
        grid.push(row);
    }
    return grid;
}

function resizeCanvas() {
    measureFont();

    rows = Math.min(MAX_ROWS, Math.floor(window.innerHeight / charHeight));
    cols = Math.ceil(window.innerWidth / charWidth);

    cssWidth = cols * charWidth;
    cssHeight = window.innerHeight;
    rowOffsetPx = (cssHeight - rows * charHeight) / 2;

    // Резкость на Retina/HiDPI: буфер канваса в физических пикселях (cssSize * dpr),
    // а сам canvas остаётся прежнего CSS-размера — иначе браузер растягивает картинку
    // и текст выглядит размытым. Матрица трансформации переводит все координаты
    // рисования обратно в "логические" CSS-пиксели, поэтому остальной код не меняется.
    dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (sourceImage) {
        pixelData = buildPixelData();
    }
}

function draw() {
    // Чёрный — всегда база на весь холст. Настраиваемый цвет фона красит только
    // полосу самих строк (rowOffsetPx..+rows*charHeight) — поля сверху/снизу
    // от MAX_ROWS остаются чёрными в любом случае, независимо от настройки.
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, cssWidth, cssHeight);
    ctx.fillStyle = canvasBgColor;
    ctx.fillRect(0, rowOffsetPx, cssWidth, rows * charHeight);

    ctx.font = `bold ${fontSize}px 'Courier New', Courier, monospace`;
    ctx.textBaseline = 'top';

    const patternLen = textPattern.length;
    const shift = Math.floor(offset);

    for (let r = 0; r < rows; r++) {
        // Округляем до целого CSS-пикселя — иначе буквы попадают между физическими
        // пикселями экрана и браузер сглаживает (размывает) их края.
        const y = Math.round(rowOffsetPx + r * charHeight);

        for (let c = 0; c < cols; c++) {
            const cell = pixelData ? pixelData[r][c] : { mode: 'fill' };
            if (cell.mode === 'hidden' || cell.mode === 'empty') continue;

            const patternIndex = (((c + shift) % patternLen) + patternLen) % patternLen;
            const char = textPattern[patternIndex];
            if (char === ' ') continue;

            ctx.fillStyle = cell.mode === 'colored'
                ? `rgb(${cell.r}, ${cell.g}, ${cell.b})`
                : '#ffffff';

            ctx.fillText(char, Math.round(c * charWidth), y);
        }
    }
}

// Для GIF: список уже раскодированных кадров (см. gif.js) — каждый кадр это
// готовый ImageData, плюс собственный canvas, куда мы их по очереди выводим
// (именно этот canvas и служит sourceImage для остального кода).
let gifFrames = null;
let gifFrameIndex = 0;
let gifElapsedInFrame = 0;
let gifCanvas = null;
let gifCtx = null;
let lastTimestamp = 0;

function advanceGif(dt) {
    if (!gifFrames || gifFrames.length <= 1) return;

    gifElapsedInFrame += dt;
    let advanced = false;

    while (gifElapsedInFrame >= gifFrames[gifFrameIndex].delay) {
        gifElapsedInFrame -= gifFrames[gifFrameIndex].delay;
        gifFrameIndex = (gifFrameIndex + 1) % gifFrames.length;
        advanced = true;
    }

    if (advanced) {
        gifCtx.putImageData(gifFrames[gifFrameIndex].imageData, 0, 0);
        pixelData = buildPixelData();
    }
}

function animate(timestamp) {
    offset += speed;

    const dt = lastTimestamp ? timestamp - lastTimestamp : 0;
    lastTimestamp = timestamp;
    advanceGif(dt);

    draw();
    requestAnimationFrame(animate);
}

function start() {
    resizeCanvas();
    requestAnimationFrame(animate);
}

function onSourceReady(source) {
    sourceImage = source;
    autoBackgroundColor = sampleBackgroundColor(source);
    backgroundColor = hexToRgb(manualBgColorHex) || autoBackgroundColor;
    start();
}

// Общая загрузка источника — принимает либо путь/URL (строка, включая то, что
// пришло через ?image=...), либо File из <input type="file"> (панель настроек).
// GIF определяется по расширению .gif в имени файла в обоих случаях.
function loadSource(fileOrUrl) {
    const isFile = fileOrUrl instanceof File;
    const name = isFile ? fileOrUrl.name : fileOrUrl;
    const isGif = /\.gif$/i.test(name);

    const getArrayBuffer = () => (isFile
        ? fileOrUrl.arrayBuffer()
        : fetch(`${fileOrUrl}?v=${Date.now()}`).then((res) => {
            // ?v=... — чтобы браузер не подсовывал закэшированную старую картинку,
            // если файл заменили, а адрес страницы остался тем же.
            if (!res.ok) throw new Error('image not found');
            return res.arrayBuffer();
        }));

    if (isGif) {
        getArrayBuffer()
            .then((buf) => {
                const gif = decodeGif(buf);
                gifFrames = gif.frames;
                gifFrameIndex = 0;
                gifElapsedInFrame = 0;
                gifCanvas = document.createElement('canvas');
                gifCanvas.width = gif.width;
                gifCanvas.height = gif.height;
                gifCtx = gifCanvas.getContext('2d');
                gifCtx.putImageData(gifFrames[0].imageData, 0, 0);
                onSourceReady(gifCanvas);
            })
            .catch(() => {
                // Картинки нет или GIF не удалось разобрать — просто едет фон
                // из текста без силуэта.
                start();
            });
    } else {
        gifFrames = null; // выключаем анимацию гифки, если раньше показывали её
        const img = new Image();
        img.onload = () => onSourceReady(img);
        img.onerror = () => start();
        img.src = isFile ? URL.createObjectURL(fileOrUrl) : `${fileOrUrl}?v=${Date.now()}`;
    }
}

loadSource(IMAGE_SRC);

window.addEventListener('resize', resizeCanvas);

// Панель настроек (шестерёнка в углу) — картинка/GIF, строки по высоте, скорость
// текста применяются сразу, без перезагрузки страницы.
const settingsToggle = document.getElementById('settingsToggle');
const settingsPanel = document.getElementById('settingsPanel');
const textInput = document.getElementById('textInput');
const imageInput = document.getElementById('imageInput');
const fitInput = document.getElementById('fitInput');
const rowsInput = document.getElementById('rowsInput');
const speedInput = document.getElementById('speedInput');
const canvasBgInput = document.getElementById('canvasBgInput');
const autoBgColorInput = document.getElementById('autoBgColorInput');
const imageBgColorInput = document.getElementById('imageBgColorInput');
const offsetYInput = document.getElementById('offsetYInput');
const offsetYValue = document.getElementById('offsetYValue');

// Color picker и range-слайдер шлют 'input' на каждое малейшее движение —
// десятки событий в секунду. Пересборка pixelData не бесплатна (offscreen
// canvas + getImageData на всю сетку), поэтому откладываем её, а не гоняем
// на каждый тик перетаскивания.
let bgRebuildTimer = null;
function scheduleRebuild() {
    if (!sourceImage) return;
    clearTimeout(bgRebuildTimer);
    bgRebuildTimer = setTimeout(() => {
        pixelData = buildPixelData();
    }, 60);
}

function applyManualBgColor(hex) {
    manualBgColorHex = hex;
    backgroundColor = hexToRgb(manualBgColorHex) || autoBackgroundColor;
    scheduleRebuild();
}

function setCustomText(value) {
    const trimmed = (value || '').trim();
    if (!trimmed) return;
    customText = trimmed.toUpperCase();
    textPattern = `${customText} `;
}

if (window.wallpaperBridge) {
    // Внутри Electron-приложения настройки — отдельное нативное окно (см.
    // electron-app/), встроенная веб-панель тут не нужна и только мешала бы.
    settingsToggle.remove();
    settingsPanel.remove();

    window.wallpaperBridge.onConfigUpdate((cfg) => {
        if (typeof cfg.text === 'string') {
            setCustomText(cfg.text);
        }
        if (typeof cfg.rows === 'number' && cfg.rows > 0) {
            MAX_ROWS = cfg.rows;
            resizeCanvas();
        }
        if (typeof cfg.speed === 'number' && !Number.isNaN(cfg.speed)) {
            speed = cfg.speed;
        }
        if (cfg.fit) {
            FIT_MODE = cfg.fit;
            if (sourceImage) pixelData = buildPixelData();
        }
        if (cfg.canvasBg) {
            canvasBgColor = cfg.canvasBg;
        }
        if ('imageBg' in cfg) {
            applyManualBgColor(cfg.imageBg);
        }
        if (typeof cfg.offsetY === 'number' && !Number.isNaN(cfg.offsetY)) {
            verticalOffset = cfg.offsetY;
            scheduleRebuild();
        }
        if (cfg.image) {
            loadSource(new File([cfg.image.bytes], cfg.image.name));
        }
    });
} else {
    textInput.value = customText;
    rowsInput.value = MAX_ROWS;
    speedInput.value = speed;
    fitInput.value = FIT_MODE;
    canvasBgInput.value = canvasBgColor;
    autoBgColorInput.checked = !manualBgColorHex;
    imageBgColorInput.value = manualBgColorHex || '#ffffff';
    imageBgColorInput.disabled = !manualBgColorHex;
    offsetYInput.value = verticalOffset;
    offsetYValue.textContent = verticalOffset;

    settingsToggle.addEventListener('click', () => {
        settingsPanel.hidden = !settingsPanel.hidden;
    });

    textInput.addEventListener('input', () => {
        setCustomText(textInput.value);
    });

    imageInput.addEventListener('change', () => {
        const file = imageInput.files[0];
        if (file) loadSource(file);
    });

    fitInput.addEventListener('change', () => {
        FIT_MODE = fitInput.value;
        if (sourceImage) pixelData = buildPixelData();
    });

    rowsInput.addEventListener('input', () => {
        const value = parseInt(rowsInput.value, 10);
        if (value > 0) {
            MAX_ROWS = value;
            resizeCanvas();
        }
    });

    speedInput.addEventListener('input', () => {
        const value = parseFloat(speedInput.value);
        if (!Number.isNaN(value)) speed = value;
    });

    canvasBgInput.addEventListener('input', () => {
        canvasBgColor = canvasBgInput.value;
    });

    autoBgColorInput.addEventListener('change', () => {
        imageBgColorInput.disabled = autoBgColorInput.checked;
        if (!autoBgColorInput.checked) {
            // Стартуем с текущего авто-определённого цвета, а не с белого по
            // умолчанию — проще подправить, чем подбирать с нуля.
            imageBgColorInput.value = rgbToHex(autoBackgroundColor || { r: 255, g: 255, b: 255 });
        }
        applyManualBgColor(autoBgColorInput.checked ? null : imageBgColorInput.value);
    });

    imageBgColorInput.addEventListener('input', () => {
        if (autoBgColorInput.checked) return;
        applyManualBgColor(imageBgColorInput.value);
    });

    offsetYInput.addEventListener('input', () => {
        verticalOffset = parseFloat(offsetYInput.value);
        offsetYValue.textContent = verticalOffset;
        scheduleRebuild();
    });
}
