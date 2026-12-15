// 原型用的图片读写：读 GIF 的某一帧（自带的小解码器），写带透明的 GIF（gifenc），写 PNG（预览用）。
// 图片统一表示为 { width, height, data: Uint8ClampedArray(RGBA) }。
// 真正放进应用时，读图交给浏览器（<img> + canvas），这里的解码器只给命令行原型用。
import { deflateSync } from 'node:zlib';
import gifenc from 'gifenc';

const { GIFEncoder, quantize, applyPalette } = gifenc;

export function createImage(width, height) {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

/** GIF 的 LZW 解码，返回颜色索引。 */
function lzwDecode(minCodeSize, bytes, pixelCount) {
  const out = new Uint8Array(pixelCount);
  const clear = 1 << minCodeSize;
  const eoi = clear + 1;
  let codeSize = minCodeSize + 1;
  let dict = [];
  const reset = () => {
    dict = [];
    for (let i = 0; i < clear; i++) dict.push([i]);
    dict.push(null, null);
    codeSize = minCodeSize + 1;
  };
  reset();
  let prev = null;
  let pos = 0;
  let bit = 0;
  const total = bytes.length * 8;
  while (bit + codeSize <= total && pos < pixelCount) {
    let code = 0;
    for (let i = 0; i < codeSize; i++, bit++) code |= ((bytes[bit >> 3] >> (bit & 7)) & 1) << i;
    if (code === clear) {
      reset();
      prev = null;
      continue;
    }
    if (code === eoi) break;
    let entry;
    if (code < dict.length && dict[code]) entry = dict[code];
    else if (prev) entry = [...prev, prev[0]];
    else break;
    for (const c of entry) if (pos < pixelCount) out[pos++] = c;
    if (prev && dict.length < 4096) dict.push([...prev, entry[0]]);
    prev = entry;
    if (dict.length === 1 << codeSize && codeSize < 12) codeSize++;
  }
  return out;
}

/** 读 GIF 的第 frameIndex 帧（按顺序叠加前面的帧，处理“恢复背景”的清除）。 */
export function readGifFrame(buffer, frameIndex = 0) {
  const b = new Uint8Array(buffer);
  if (String.fromCharCode(...b.subarray(0, 3)) !== 'GIF') throw new Error('不是 GIF 文件');
  const width = b[6] | (b[7] << 8);
  const height = b[8] | (b[9] << 8);
  let p = 13;
  const readTable = (flags) => {
    const n = 2 << (flags & 7);
    const t = b.subarray(p, p + n * 3);
    p += n * 3;
    return t;
  };
  const globalTable = b[10] & 0x80 ? readTable(b[10]) : null;
  const canvas = new Uint8ClampedArray(width * height * 4);
  let frame = 0;
  let transparent = -1;
  let disposal = 0;
  const readBlocks = () => {
    const parts = [];
    while (b[p]) {
      parts.push(b.subarray(p + 1, p + 1 + b[p]));
      p += b[p] + 1;
    }
    p++;
    return parts;
  };
  while (p < b.length) {
    const tag = b[p++];
    if (tag === 0x3b) break;
    if (tag === 0x21) {
      const label = b[p++];
      const blocks = readBlocks();
      if (label === 0xf9 && blocks[0]) {
        disposal = (blocks[0][0] >> 2) & 7;
        transparent = blocks[0][0] & 1 ? blocks[0][3] : -1;
      }
      continue;
    }
    if (tag !== 0x2c) throw new Error('GIF 格式不认识');
    const fx = b[p] | (b[p + 1] << 8);
    const fy = b[p + 2] | (b[p + 3] << 8);
    const fw = b[p + 4] | (b[p + 5] << 8);
    const fh = b[p + 6] | (b[p + 7] << 8);
    const flags = b[p + 8];
    p += 9;
    const table = flags & 0x80 ? readTable(flags) : globalTable;
    const minCode = b[p++];
    const data = Buffer.concat(readBlocks());
    const idx = lzwDecode(minCode, data, fw * fh);
    const rowOrder = [];
    if (flags & 0x40) for (const [start, step] of [[0, 8], [4, 8], [2, 4], [1, 2]]) for (let y = start; y < fh; y += step) rowOrder.push(y);
    else for (let y = 0; y < fh; y++) rowOrder.push(y);
    rowOrder.forEach((y, row) => {
      for (let x = 0; x < fw; x++) {
        const c = idx[row * fw + x];
        if (c === transparent) continue;
        const cx = fx + x;
        const cy = fy + y;
        if (cx >= width || cy >= height) continue;
        canvas.set([table[c * 3], table[c * 3 + 1], table[c * 3 + 2], 255], (cy * width + cx) * 4);
      }
    });
    if (frame === frameIndex) return { width, height, data: canvas };
    if (disposal === 2) for (let y = fy; y < fy + fh; y++) canvas.fill(0, (y * width + fx) * 4, (y * width + fx + fw) * 4);
    frame++;
    transparent = -1;
    disposal = 0;
  }
  throw new Error(`GIF 里没有第 ${frameIndex} 帧`);
}

/** 多帧写成循环、透明背景的 GIF。所有帧共用一个调色板，索引 0 是透明色。 */
export function writeGif(frames, delayMs) {
  const { width, height } = frames[0];
  // 只用不透明的像素算调色板
  const opaque = [];
  for (const f of frames) {
    for (let p = 0; p < width * height; p++) {
      if (f.data[p * 4 + 3] >= 128) opaque.push(f.data[p * 4], f.data[p * 4 + 1], f.data[p * 4 + 2], 255);
    }
  }
  const palette = quantize(new Uint8Array(opaque.length ? opaque : [0, 0, 0, 255]), 255, { format: 'rgb565' });
  const fullPalette = [[0, 0, 0], ...palette];
  const gif = GIFEncoder();
  frames.forEach((f, i) => {
    const idx = applyPalette(f.data, palette, 'rgb565');
    const out = new Uint8Array(width * height);
    for (let p = 0; p < out.length; p++) out[p] = f.data[p * 4 + 3] >= 128 ? idx[p] + 1 : 0;
    gif.writeFrame(out, width, height, {
      palette: i === 0 ? fullPalette : undefined,
      delay: delayMs,
      transparent: true,
      transparentIndex: 0,
      repeat: i === 0 ? 0 : undefined,
      dispose: 2,
    });
  });
  gif.finish();
  return Buffer.from(gif.bytes());
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

/** RGBA 图写成 PNG（预览、对照用）。 */
export function writePng(img) {
  const { width, height, data } = img;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    Buffer.from(data.buffer, data.byteOffset + y * width * 4, width * 4).copy(raw, y * (width * 4 + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** 把多帧排成一张对照图（浅色底），方便一眼看完一个动作。 */
export function contactSheet(frames, cols, scale = 1, bg = [214, 226, 238]) {
  const { width, height } = frames[0];
  const rows = Math.ceil(frames.length / cols);
  const sheet = createImage(cols * width * scale, rows * height * scale);
  for (let p = 0; p < sheet.width * sheet.height; p++) sheet.data.set([...bg, 255], p * 4);
  frames.forEach((f, i) => {
    const ox = (i % cols) * width * scale;
    const oy = Math.floor(i / cols) * height * scale;
    for (let y = 0; y < height * scale; y++) {
      for (let x = 0; x < width * scale; x++) {
        const s = (Math.floor(y / scale) * width + Math.floor(x / scale)) * 4;
        if (f.data[s + 3] < 128) continue;
        sheet.data.set(f.data.subarray(s, s + 3), ((oy + y) * sheet.width + ox + x) * 4);
      }
    }
  });
  return sheet;
}
