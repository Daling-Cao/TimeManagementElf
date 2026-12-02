'use strict';
// 角色包（zip）的读取校验 / 安装 / 导出。
// readPackage 是所有不可信 zip 的唯一入口：只允许 figure.json + 图片，逐项检查大小、名字和图片魔数。

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { unzip, zip } = require('./zip.cjs');
const { cleanFigure } = require('./figure-schema.cjs');

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_TOTAL_BYTES = 150 * 1024 * 1024;
const MAX_FILES = 300;
const IMAGE_EXTS = ['gif', 'png', 'webp', 'jpg'];
const ENTRY_RE = /^[A-Za-z0-9._ -]{1,100}\.(json|gif|png|webp|jpg)$/i;
// figures/ 下已被占用的目录名（收件箱）
const INTERNAL_IDS = ['inbox'];

function ascii(buf, start, text) {
  if (buf.length < start + text.length) return false;
  for (let i = 0; i < text.length; i++) if (buf[start + i] !== text.charCodeAt(i)) return false;
  return true;
}

/** 按魔数判断内容是不是对应扩展名的图片 */
function isImage(buf, ext) {
  if (!(buf instanceof Uint8Array)) return false;
  switch (String(ext).toLowerCase().replace(/^\./, '')) {
    case 'gif':
      return ascii(buf, 0, 'GIF87a') || ascii(buf, 0, 'GIF89a');
    case 'png':
      return buf.length >= 8 && buf[0] === 0x89 && ascii(buf, 1, 'PNG') && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a;
    case 'jpg':
      return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    case 'webp':
      return ascii(buf, 0, 'RIFF') && ascii(buf, 8, 'WEBP');
    default:
      return false;
  }
}

function extOf(name) {
  return name.slice(name.lastIndexOf('.') + 1).toLowerCase();
}

function checkEntryName(name) {
  if (name.includes('/') || name.includes('\\') || name.includes('..') || name.includes(':') || name.includes('\0')) {
    throw new Error(`角色包含不允许的路径：${name}`);
  }
  if (!ENTRY_RE.test(name)) throw new Error(`角色包含不允许的文件：${name}`);
  const ext = extOf(name);
  if (ext === 'json' && name !== 'figure.json') throw new Error(`角色包含不允许的文件：${name}`);
}

/** @param {Uint8Array} zip @returns {{ figure: object, files: Map<string, Uint8Array> }} */
function readPackage(zip_) {
  if (!(zip_ instanceof Uint8Array)) throw new Error('角色包不是有效的 zip 文件');
  const raw = unzip(zip_, { maxFileBytes: MAX_FILE_BYTES, maxTotalBytes: MAX_TOTAL_BYTES, maxFiles: MAX_FILES });
  for (const name of raw.keys()) checkEntryName(name);
  const figureBytes = raw.get('figure.json');
  if (!figureBytes) throw new Error('角色包里缺少 figure.json');

  const images = new Map();
  for (const [name, buf] of raw) {
    if (name === 'figure.json') continue;
    if (!IMAGE_EXTS.includes(extOf(name)) || !isImage(buf, extOf(name))) {
      throw new Error(`文件内容不是有效的图片：${name}`);
    }
    images.set(name, buf);
  }

  let parsed;
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(figureBytes));
  } catch {
    throw new Error('figure.json 不是有效的 JSON');
  }
  const figure = cleanFigure(parsed, { files: new Set(images.keys()) });

  // 只保留 figure.json 实际引用的图片
  const used = new Set();
  for (const a of Object.values(figure.actions)) for (const f of Object.values(a.files)) used.add(f);
  for (const food of figure.foods) if (food.icon) used.add(food.icon);
  const files = new Map();
  for (const name of [...used].sort()) files.set(name, images.get(name));
  return { figure, files };
}

function removeDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

/** 安装时实际使用的 id：被占用（内置 / inbox）就依次改成 <id>-2、<id>-3… */
function targetId(baseId, reservedIds = []) {
  const reserved = new Set([...reservedIds, ...INTERNAL_IDS]);
  let id = baseId;
  for (let n = 2; reserved.has(id); n++) {
    const suffix = `-${n}`;
    id = `${baseId.slice(0, 40 - suffix.length)}${suffix}`;
  }
  return id;
}

/**
 * 把读取好的角色包写到 <root>/<id>/。先写临时目录，成功后再换入；旧版本移到 <root>/.backup/<id>/。
 * @returns {{ id: string, dir: string }}
 */
function writeFigureDir(root, pkg, opts = {}) {
  const id = targetId(pkg.figure.id, opts.reservedIds);
  const figure = { ...pkg.figure, id };

  fs.mkdirSync(root, { recursive: true });
  const tmp = path.join(root, `.tmp-${crypto.randomBytes(6).toString('hex')}`);
  const dir = path.join(root, id);
  try {
    fs.mkdirSync(tmp);
    fs.writeFileSync(path.join(tmp, 'figure.json'), JSON.stringify(figure, null, 2));
    for (const [name, buf] of pkg.files) fs.writeFileSync(path.join(tmp, name), buf);

    let backup = null;
    if (fs.existsSync(dir)) {
      const backupRoot = path.join(root, '.backup');
      fs.mkdirSync(backupRoot, { recursive: true });
      backup = path.join(backupRoot, id);
      removeDir(backup);
      fs.renameSync(dir, backup);
    }
    try {
      fs.renameSync(tmp, dir);
    } catch (e) {
      if (backup) fs.renameSync(backup, dir);
      throw e;
    }
  } catch (e) {
    removeDir(tmp);
    throw e;
  }
  return { id, dir };
}

/** 把 <dir>/figure.json 和它引用的文件打成 zip（不含 .local-edits 等其它内容） */
function exportFigure(dir) {
  const parsed = JSON.parse(fs.readFileSync(path.join(dir, 'figure.json'), 'utf8'));
  const present = new Set(fs.readdirSync(dir).filter((n) => ENTRY_RE.test(n) && n !== 'figure.json'));
  const figure = cleanFigure(parsed, { files: present });
  const entries = new Map([['figure.json', new Uint8Array(Buffer.from(JSON.stringify(figure, null, 2)))]]);
  const used = new Set();
  for (const a of Object.values(figure.actions)) for (const f of Object.values(a.files)) used.add(f);
  for (const food of figure.foods) if (food.icon) used.add(food.icon);
  for (const name of used) entries.set(name, new Uint8Array(fs.readFileSync(path.join(dir, name))));
  return zip(entries);
}

module.exports = { readPackage, writeFigureDir, exportFigure, isImage, targetId, MAX_FILE_BYTES };
