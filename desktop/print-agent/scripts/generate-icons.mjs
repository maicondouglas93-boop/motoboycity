import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const assetsDir = path.resolve(process.cwd(), 'assets');
fs.mkdirSync(assetsDir, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Desenha um ícone nítido de impressora térmica em um quadrado arredondado,
 * com ponto de status opcional para a bandeja do sistema.
 */
function renderPrinterIcon(size, bgColor, dotColor = null) {
  const buf = Buffer.alloc(size * size * 4);
  const setPx = (x, y, [r, g, b, a = 255]) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const idx = (y * size + x) * 4;
    buf[idx] = r;
    buf[idx + 1] = g;
    buf[idx + 2] = b;
    buf[idx + 3] = a;
  };

  const radius = size * 0.22;
  const white = [255, 255, 255, 255];
  const ink = [30, 41, 59, 255];

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = Math.max(radius - x, 0, x - (size - 1 - radius));
      const dy = Math.max(radius - y, 0, y - (size - 1 - radius));
      if (dx * dx + dy * dy <= radius * radius) {
        setPx(x, y, bgColor);
      }
    }
  }

  const fillRect = (x0, y0, x1, y1, color) => {
    const sx = Math.max(0, Math.round(x0 * size));
    const sy = Math.max(0, Math.round(y0 * size));
    const ex = Math.min(size, Math.round(x1 * size));
    const ey = Math.min(size, Math.round(y1 * size));
    for (let y = sy; y < ey; y += 1) {
      for (let x = sx; x < ex; x += 1) {
        setPx(x, y, color);
      }
    }
  };

  // Papel superior
  fillRect(0.28, 0.16, 0.72, 0.36, white);
  // Corpo da impressora
  fillRect(0.16, 0.34, 0.84, 0.64, white);
  // Recorte interno escuro
  fillRect(0.24, 0.52, 0.76, 0.60, bgColor);
  // Comanda saindo embaixo
  fillRect(0.28, 0.56, 0.72, 0.84, white);
  // Linhas da comanda
  fillRect(0.34, 0.64, 0.66, 0.68, ink);
  fillRect(0.34, 0.73, 0.58, 0.77, ink);

  // Ponto de status no canto inferior direito (para bandeja)
  if (dotColor) {
    const cx = size * 0.78;
    const cy = size * 0.78;
    const outerR = size * 0.21;
    const innerR = size * 0.15;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const dist = Math.hypot(x - cx, y - cy);
        if (dist <= innerR) setPx(x, y, dotColor);
        else if (dist <= outerR) setPx(x, y, white);
      }
    }
  }

  return encodePng(size, size, buf);
}

/** Empacota múltiplos PNGs num arquivo .ico válido para Windows / NSIS. */
function buildIco(pngEntries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // icon type
  header.writeUInt16LE(pngEntries.length, 4);

  const dirEntries = [];
  let offset = 6 + pngEntries.length * 16;
  for (const { size, png } of pngEntries) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4); // planes
    entry.writeUInt16LE(32, 6); // bpp
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...pngEntries.map((e) => e.png)]);
}

const brandOrange = [194, 65, 12, 255]; // #c2410c
const green = [22, 163, 74, 255];
const amber = [217, 119, 6, 255];
const red = [220, 38, 38, 255];

const icoSizes = [16, 24, 32, 48, 64, 256];
const icoEntries = icoSizes.map((size) => ({
  size,
  png: renderPrinterIcon(size, brandOrange),
}));
fs.writeFileSync(path.join(assetsDir, 'icon.ico'), buildIco(icoEntries));
fs.writeFileSync(path.join(assetsDir, 'icon.png'), icoEntries[icoEntries.length - 1].png);
fs.writeFileSync(path.join(assetsDir, 'tray-online.png'), renderPrinterIcon(32, brandOrange, green));
fs.writeFileSync(path.join(assetsDir, 'tray-paused.png'), renderPrinterIcon(32, brandOrange, amber));
fs.writeFileSync(path.join(assetsDir, 'tray-offline.png'), renderPrinterIcon(32, brandOrange, red));

console.log('Ícones gerados em', assetsDir);
