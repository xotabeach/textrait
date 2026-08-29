// Минимальный декодер GIF89a без зависимостей: разбирает файл на отдельные кадры,
// каждый кадр — уже полностью скомпонованный ImageData (с учётом disposal-методов
// и локальных/глобальных таблиц цветов), плюс его задержка в миллисекундах.
// Нужен потому, что браузер не анимирует GIF в <img>, если элемент визуально
// целиком перекрыт другим (наш непрозрачный canvas) — поэтому кадры листаем сами.

function decodeGif(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    let p = 0;

    function u16() {
        const v = bytes[p] | (bytes[p + 1] << 8);
        p += 2;
        return v;
    }

    const sig = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5]);
    if (sig !== 'GIF87a' && sig !== 'GIF89a') {
        throw new Error('Not a GIF file');
    }
    p = 6;

    const width = u16();
    const height = u16();
    const screenPacked = bytes[p++];
    const gctFlag = (screenPacked & 0x80) !== 0;
    const gctSize = 2 << (screenPacked & 0x07);
    p++; // background color index — не используем
    p++; // pixel aspect ratio — не используем

    let globalColorTable = null;
    if (gctFlag) {
        globalColorTable = bytes.subarray(p, p + gctSize * 3);
        p += gctSize * 3;
    }

    const frames = [];
    let canvasBuf = new Uint8ClampedArray(width * height * 4);
    let prevDisposal = 0;
    let prevRect = null;
    let prevSnapshot = null;

    let gceDelay = 10;
    let gceTransparentFlag = false;
    let gceTransparentIndex = -1;
    let gceDisposal = 0;

    while (p < bytes.length) {
        const blockType = bytes[p++];

        if (blockType === 0x21) {
            const label = bytes[p++];
            if (label === 0xf9) {
                p++; // block size, всегда 4
                const packed = bytes[p++];
                gceDisposal = (packed >> 2) & 0x07;
                gceTransparentFlag = (packed & 0x01) !== 0;
                gceDelay = bytes[p] | (bytes[p + 1] << 8);
                p += 2;
                gceTransparentIndex = bytes[p++];
                p++; // block terminator
            } else {
                let blockSize = bytes[p++];
                while (blockSize !== 0) {
                    p += blockSize;
                    blockSize = bytes[p++];
                }
            }
        } else if (blockType === 0x2c) {
            const left = u16();
            const top = u16();
            const fw = u16();
            const fh = u16();
            const idPacked = bytes[p++];
            const lctFlag = (idPacked & 0x80) !== 0;
            const interlaced = (idPacked & 0x40) !== 0;
            const lctSize = 2 << (idPacked & 0x07);

            let colorTable = globalColorTable;
            if (lctFlag) {
                colorTable = bytes.subarray(p, p + lctSize * 3);
                p += lctSize * 3;
            }

            const minCodeSize = bytes[p++];
            const dataBytes = [];
            let blockSize = bytes[p++];
            while (blockSize !== 0) {
                for (let i = 0; i < blockSize; i++) dataBytes.push(bytes[p + i]);
                p += blockSize;
                blockSize = bytes[p++];
            }

            const indices = lzwDecode(minCodeSize, dataBytes);

            if (prevDisposal === 2 && prevRect) {
                clearRect(canvasBuf, width, prevRect);
            } else if (prevDisposal === 3 && prevSnapshot) {
                canvasBuf = prevSnapshot.slice();
            }

            const snapshotBeforeThisFrame = gceDisposal === 3 ? canvasBuf.slice() : null;

            compositeFrame(
                canvasBuf, width, height,
                indices, fw, fh, left, top,
                colorTable, gceTransparentFlag ? gceTransparentIndex : -1,
                interlaced,
            );

            const delayMs = Math.max((gceDelay || 10) * 10, 20);
            frames.push({ imageData: new ImageData(canvasBuf.slice(), width, height), delay: delayMs });

            prevDisposal = gceDisposal;
            prevRect = { left, top, w: fw, h: fh };
            prevSnapshot = snapshotBeforeThisFrame;

            gceDelay = 10;
            gceTransparentFlag = false;
            gceTransparentIndex = -1;
            gceDisposal = 0;
        } else if (blockType === 0x3b) {
            break; // trailer
        } else {
            break; // неизвестный/битый блок — не зацикливаемся
        }
    }

    if (frames.length === 0) {
        throw new Error('GIF has no frames');
    }

    return { width, height, frames };
}

function clearRect(buf, canvasWidth, rect) {
    for (let y = rect.top; y < rect.top + rect.h; y++) {
        const rowStart = (y * canvasWidth + rect.left) * 4;
        for (let x = 0; x < rect.w; x++) {
            const idx = rowStart + x * 4;
            buf[idx] = 0;
            buf[idx + 1] = 0;
            buf[idx + 2] = 0;
            buf[idx + 3] = 0;
        }
    }
}

function compositeFrame(buf, canvasWidth, canvasHeight, indices, fw, fh, left, top, colorTable, transparentIndex, interlaced) {
    let rowOrder = null;
    if (interlaced) {
        rowOrder = [];
        for (let y = 0; y < fh; y += 8) rowOrder.push(y);
        for (let y = 4; y < fh; y += 8) rowOrder.push(y);
        for (let y = 2; y < fh; y += 4) rowOrder.push(y);
        for (let y = 1; y < fh; y += 2) rowOrder.push(y);
    }

    let idx = 0;
    for (let row = 0; row < fh; row++) {
        const y = interlaced ? rowOrder[row] : row;
        const destY = top + y;
        if (destY < 0 || destY >= canvasHeight) {
            idx += fw;
            continue;
        }
        for (let x = 0; x < fw; x++) {
            const colorIndex = indices[idx++];
            const destX = left + x;
            if (destX < 0 || destX >= canvasWidth) continue;
            if (colorIndex === transparentIndex || colorIndex === undefined) continue;

            const ci = colorIndex * 3;
            const di = (destY * canvasWidth + destX) * 4;
            buf[di] = colorTable[ci];
            buf[di + 1] = colorTable[ci + 1];
            buf[di + 2] = colorTable[ci + 2];
            buf[di + 3] = 255;
        }
    }
}

// Классический LZW-декодер переменной длины кода для GIF (коды читаются
// младшим битом вперёд, начиная с minCodeSize+1 бит за код).
function lzwDecode(minCodeSize, data) {
    const CLEAR = 1 << minCodeSize;
    const EOI = CLEAR + 1;

    let codeSize = minCodeSize + 1;
    let dict = [];
    let next = EOI + 1;

    function resetDict() {
        dict = new Array(EOI + 1);
        for (let i = 0; i < CLEAR; i++) dict[i] = [i];
        next = EOI + 1;
        codeSize = minCodeSize + 1;
    }
    resetDict();

    let bitPos = 0;
    const totalBits = data.length * 8;

    function readCode() {
        let code = 0;
        for (let i = 0; i < codeSize; i++) {
            if (bitPos >= totalBits) return EOI;
            const byteIndex = bitPos >> 3;
            const bitIndex = bitPos & 7;
            const bit = (data[byteIndex] >> bitIndex) & 1;
            code |= bit << i;
            bitPos++;
        }
        return code;
    }

    const output = [];
    let prevCode = null;

    while (true) {
        const code = readCode();
        if (code === CLEAR) {
            resetDict();
            prevCode = null;
            continue;
        }
        if (code === EOI) break;

        let entry;
        if (code < dict.length && dict[code]) {
            entry = dict[code];
        } else if (code === next && prevCode !== null) {
            entry = dict[prevCode].concat([dict[prevCode][0]]);
        } else {
            break; // битый поток — прекращаем, что успели декодировать, то и покажем
        }

        for (let k = 0; k < entry.length; k++) output.push(entry[k]);

        if (prevCode !== null && next < 4096) {
            dict[next] = dict[prevCode].concat([entry[0]]);
            next++;
            if (next === (1 << codeSize) && codeSize < 12) {
                codeSize++;
            }
        }

        prevCode = code;
    }

    return output;
}
