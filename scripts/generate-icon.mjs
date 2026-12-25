import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const assetsDir = path.resolve('assets');
fs.mkdirSync(assetsDir, { recursive: true });

// CRC32 helper for PNG chunks
const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  crcTable[i] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  const crcInput = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function makePng(size) {
  const raw = Buffer.alloc(size * (1 + size * 4));
  const cx = size / 2;
  const cy = size / 2;
  const corner = size * 0.22;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0; // filter: None
    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 4;
      // Rounded square mask
      const dx = Math.max(Math.abs(x + 0.5 - cx) - (size / 2 - corner), 0);
      const dy = Math.max(Math.abs(y + 0.5 - cy) - (size / 2 - corner), 0);
      const dist = Math.hypot(dx, dy);
      if (dist > corner + 0.5) {
        raw[px] = 0;
        raw[px + 1] = 0;
        raw[px + 2] = 0;
        raw[px + 3] = 0;
        continue;
      }

      const alpha = dist > corner - 0.5 ? Math.round((corner + 0.5 - dist) * 255) : 255;

      // SJTU Crimson gradient (#C8102E -> #8C0B22)
      const t = (x + y) / (2 * size);
      let r = Math.round(200 - t * 62);
      let g = Math.round(20 - t * 8);
      let b = Math.round(48 - t * 14);

      // White lightning bolt / quick-register emblem in the center
      const nx = (x + 0.5) / size;
      const ny = (y + 0.5) / size;
      const inUpper =
        ny >= 0.19 &&
        ny <= 0.54 &&
        nx >= 0.56 - (ny - 0.19) * 0.92 &&
        nx <= 0.58 - (ny - 0.19) * 0.18;
      const inLower =
        ny >= 0.45 &&
        ny <= 0.81 &&
        nx >= 0.42 + (ny - 0.45) * 0.16 &&
        nx <= 0.72 - (ny - 0.45) * 0.86;
      // Subtle ring around center
      const ringDist = Math.hypot(nx - 0.5, ny - 0.5);
      const inRing = ringDist >= 0.36 && ringDist <= 0.405;

      if (inUpper || inLower) {
        r = 255;
        g = 255;
        b = 255;
      } else if (inRing) {
        r = Math.round(r * 0.72 + 255 * 0.28);
        g = Math.round(g * 0.72 + 240 * 0.28);
        b = Math.round(b * 0.72 + 220 * 0.28);
      }

      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = alpha;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function makeIco(pngBuffers, sizes) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // icon type
  header.writeUInt16LE(pngBuffers.length, 4);

  const dirEntries = [];
  let offset = 6 + 16 * pngBuffers.length;
  for (let i = 0; i < pngBuffers.length; i++) {
    const size = sizes[i];
    const entry = Buffer.alloc(16);
    entry[0] = size === 256 ? 0 : size;
    entry[1] = size === 256 ? 0 : size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4); // planes
    entry.writeUInt16LE(32, 6); // bpp
    entry.writeUInt32LE(pngBuffers[i].length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += pngBuffers[i].length;
  }

  return Buffer.concat([header, ...dirEntries, ...pngBuffers]);
}

const icon256 = makePng(256);
const icon64 = makePng(64);
const icon32 = makePng(32);
const icon16 = makePng(16);

fs.writeFileSync(path.join(assetsDir, 'icon.png'), icon256);
fs.writeFileSync(path.join(assetsDir, 'tray.png'), icon32);
fs.writeFileSync(path.join(assetsDir, 'icon.ico'), makeIco([icon16, icon32, icon64, icon256], [16, 32, 64, 256]));

console.log('Generated assets/icon.png, assets/tray.png, and assets/icon.ico');
