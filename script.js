const IMAGE_SRC = 'miku.png';
// Фиксированный масштаб символа в пикселях — это и есть "разрешение". Не зависит
// ни от размера окна, ни от количества строк: буквы всегда одного размера.
const CHAR_PX = 13;
const DARK_THRESHOLD = 40;
const BG_COLOR_THRESHOLD = 40;

// Текст и высоту (кол-во строк) можно переопределить через ?text=...&rows=... в URL
// (так их передают лаунчеры run_mac.command / run_windows.bat своими аргументами).
const params = new URLSearchParams(location.search);
const customText = (params.get('text') || 'MIKU').trim().toUpperCase();
const textPattern = `${customText} `;

// Сколько строк максимум показываем по высоте. Если по CHAR_PX влезает больше —
// лишнее не рисуется, а остаётся чёрным полем сверху и снизу (блок центрируется).
const MAX_ROWS = parseInt(params.get('rows'), 10) || 25;
let offset = 0;
const speed = 0.15;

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

// Берёт цвет фона из углов картинки (для JPG/непрозрачных PNG без альфы),
// чтобы можно было вырезать силуэт даже без прозрачности.
function sampleBackgroundColor(image) {
    const probe = document.createElement('canvas');
    probe.width = image.width;
    probe.height = image.height;
    const probeCtx = probe.getContext('2d');
    probeCtx.drawImage(image, 0, 0);

    const size = Math.max(4, Math.round(Math.min(image.width, image.height) * 0.03));
    const corners = [
        [0, 0],
        [image.width - size, 0],
        [0, image.height - size],
        [image.width - size, image.height - size],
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

    const imgRatio = sourceImage.width / sourceImage.height;

    // Всегда на всю ширину — по вертикали центрируем в пределах rows (лишнее
    // сверху/снизу обрежется, canvas клипует сам).
    const dw = cols;
    const dh = cols / imgRatio;
    const dx = 0;
    const dy = (rows - dh) / 2;

    offCtx.drawImage(sourceImage, 0, 0, sourceImage.width, sourceImage.height, dx, dy, dw, dh);
    const { data } = offCtx.getImageData(0, 0, cols, rows);

    const grid = [];
    for (let r = 0; r < rows; r++) {
        const row = [];
        for (let c = 0; c < cols; c++) {
            const insideImage = c >= dx && c < dx + dw && r >= dy && r < dy + dh;
            if (!insideImage) {
                row.push({ r: 0, g: 0, b: 0, mode: 'empty' });
                continue;
            }

            const i = (r * cols + c) * 4;
            const red = data[i];
            const green = data[i + 1];
            const blue = data[i + 2];
            const alpha = data[i + 3];
            const brightness = (red + green + blue) / 3;

            let mode = 'fill';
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
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, cssWidth, cssHeight);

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

function animate() {
    offset += speed;
    draw();
    requestAnimationFrame(animate);
}

function start() {
    resizeCanvas();
    animate();
}

const img = new Image();
img.onload = () => {
    sourceImage = img;
    backgroundColor = sampleBackgroundColor(img);
    start();
};
img.onerror = () => {
    // Картинки нет рядом со скриптом — просто едет фон из "MIKU" без силуэта.
    start();
};
// ?v=... — чтобы браузер не подсовывал закэшированную старую картинку,
// если файл miku.png заменили, а адрес страницы остался тем же.
img.src = `${IMAGE_SRC}?v=${Date.now()}`;

window.addEventListener('resize', resizeCanvas);
