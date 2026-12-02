'use strict';
// 最小 zip 读写，只依赖 node:zlib。读取走 End-of-Central-Directory + 中央目录，
// 在解压前就按目录里声明的大小做限制；不支持 zip64 / 加密 / deflate 以外的压缩方式。

const zlib = require('node:zlib');

const SIG_EOCD = 0x06054b50;
const SIG_CEN = 0x02014b50;
const SIG_LOC = 0x04034b50;
const SIG_ZIP64_LOC = 0x07064b50;
const MAX_COMMENT = 0xffff;

function bad(msg) {
  return new Error(msg || '不是有效的 zip 文件');
}

function findEocd(dv, len) {
  const min = Math.max(0, len - 22 - MAX_COMMENT);
  for (let i = len - 22; i >= min; i--) {
    if (dv.getUint32(i, true) === SIG_EOCD) return i;
  }
  throw bad();
}

/**
 * @param {Uint8Array} buf
 * @param {{ maxFileBytes: number, maxTotalBytes: number, maxFiles: number }} limits
 * @returns {Map<string, Uint8Array>}
 */
function unzip(buf, limits) {
  if (!(buf instanceof Uint8Array) || buf.length < 22) throw bad();
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const len = buf.length;
  const eocd = findEocd(dv, len);
  const count = dv.getUint16(eocd + 10, true);
  const cdSize = dv.getUint32(eocd + 12, true);
  const cdOffset = dv.getUint32(eocd + 16, true);
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) throw bad('不支持 zip64 压缩包');
  if (eocd >= 20 && dv.getUint32(eocd - 20, true) === SIG_ZIP64_LOC) throw bad('不支持 zip64 压缩包');
  if (count > limits.maxFiles) throw bad(`压缩包文件太多（最多 ${limits.maxFiles} 个）`);
  if (cdOffset + cdSize > eocd) throw bad();

  // 第一遍：读完整个中央目录并检查声明的大小，什么都不解压
  const entries = [];
  let p = cdOffset;
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > len || dv.getUint32(p, true) !== SIG_CEN) throw bad();
    const flags = dv.getUint16(p + 8, true);
    const method = dv.getUint16(p + 10, true);
    const crc = dv.getUint32(p + 16, true);
    const csize = dv.getUint32(p + 20, true);
    const usize = dv.getUint32(p + 24, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const localOffset = dv.getUint32(p + 42, true);
    if (p + 46 + nameLen + extraLen + commentLen > len) throw bad();
    if (flags & 0x41) throw bad('不支持加密的压缩包');
    if (method !== 0 && method !== 8) throw bad('不支持的压缩方式');
    if (csize === 0xffffffff || usize === 0xffffffff || localOffset === 0xffffffff) throw bad('不支持 zip64 压缩包');
    let name;
    try {
      name = new TextDecoder('utf-8', { fatal: true }).decode(buf.subarray(p + 46, p + 46 + nameLen));
    } catch {
      throw bad('压缩包里的文件名编码不正确');
    }
    if (usize > limits.maxFileBytes) throw bad(`文件太大（单个最多 ${Math.round(limits.maxFileBytes / 1048576)} MB）：${name}`);
    total += usize;
    if (total > limits.maxTotalBytes) throw bad(`压缩包太大（最多 ${Math.round(limits.maxTotalBytes / 1048576)} MB）`);
    entries.push({ name, flags, method, crc, csize, usize, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }

  // 第二遍：解压并校验
  const out = new Map();
  for (const e of entries) {
    if (out.has(e.name)) throw bad(`压缩包里有重复的文件：${e.name}`);
    const lo = e.localOffset;
    if (lo + 30 > len || dv.getUint32(lo, true) !== SIG_LOC) throw bad();
    if (!(e.flags & 0x08)) {
      // 没有 data descriptor：本地头里的大小必须和中央目录一致
      if (dv.getUint32(lo + 18, true) !== e.csize || dv.getUint32(lo + 22, true) !== e.usize) throw bad('压缩包大小信息不一致');
    }
    const start = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true);
    if (start + e.csize > len) throw bad();
    const data = buf.subarray(start, start + e.csize);
    let content;
    if (e.method === 0) {
      if (e.csize !== e.usize) throw bad('压缩包大小信息不一致');
      content = Uint8Array.from(data);
    } else {
      try {
        content = new Uint8Array(zlib.inflateRawSync(data, { maxOutputLength: Math.max(1, e.usize) }));
      } catch {
        throw bad('压缩数据已损坏');
      }
      if (content.length !== e.usize) throw bad('压缩包大小信息不一致');
    }
    if (zlib.crc32(content) !== e.crc) throw bad(`文件校验失败：${e.name}`);
    out.set(e.name, content);
  }
  return out;
}

/** @param {Map<string, Uint8Array>} entries @returns {Uint8Array} */
function zip(entries) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const comp = zlib.deflateRawSync(data);
    const crc = zlib.crc32(data);
    const loc = Buffer.alloc(30);
    loc.writeUInt32LE(SIG_LOC, 0);
    loc.writeUInt16LE(20, 4);
    loc.writeUInt16LE(0x0800, 6);
    loc.writeUInt16LE(8, 8);
    loc.writeUInt16LE(0, 10);
    loc.writeUInt16LE(0x21, 12); // 1980-01-01
    loc.writeUInt32LE(crc, 14);
    loc.writeUInt32LE(comp.length, 18);
    loc.writeUInt32LE(data.length, 22);
    loc.writeUInt16LE(nameBuf.length, 26);
    parts.push(loc, nameBuf, comp);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(SIG_CEN, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt16LE(8, 10);
    cen.writeUInt16LE(0, 12);
    cen.writeUInt16LE(0x21, 14);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(comp.length, 20);
    cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt32LE(offset, 42);
    central.push(cen, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  }
  const cdBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(SIG_EOCD, 0);
  end.writeUInt16LE(entries.size, 8);
  end.writeUInt16LE(entries.size, 10);
  end.writeUInt32LE(cdBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, cdBuf, end]));
}

module.exports = { unzip, zip };
