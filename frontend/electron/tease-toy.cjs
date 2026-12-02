// 逗猫玩具：一个跟着鼠标的小透明窗口（点击穿透），显示蝴蝶 / 羽毛 / 激光点 / 毛线球 / 小老鼠，
// 或者用户自己选的 GIF / PNG / WebP 动画。系统鼠标指针本身无法在别的程序里替换，
// 所以玩具会带一点惯性地飘在指针旁边，小猫追的是玩具。
const { BrowserWindow, dialog, screen } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const log = require('./logger.cjs');

const SIZE = 96;
const TOYS = [
  { id: 'butterfly', name: '🦋 小蝴蝶' },
  { id: 'feather', name: '🪶 羽毛' },
  { id: 'laser', name: '🔴 激光点' },
  { id: 'yarn', name: '🧶 毛线球' },
  { id: 'mouse', name: '🐭 小老鼠' },
];
const IMAGE_TYPES = {
  '.gif': 'image/gif',
  '.png': 'image/png',
  '.apng': 'image/apng',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
};
const MAX_CUSTOM_BYTES = 5 * 1024 * 1024;

let ctx = null; // { dir, getSettings, writeSettings, load }
/** @type {BrowserWindow | null} */
let win = null;
let loaded = false;
let toyId = 'butterfly';
let customUrl = '';

// 平滑后的玩具位置（窗口中心，DIP）
let pos = { x: 0, y: 0 };
let prevPos = { x: 0, y: 0 };
let speed = 0;
let lastPlaced = { x: NaN, y: NaN };

function init(options) {
  ctx = options;
  const settings = ctx.getSettings();
  if (TOYS.some((t) => t.id === settings.teaseToy) || settings.teaseToy === 'custom') {
    toyId = settings.teaseToy;
  }
  if (toyId === 'custom' && !loadCustom()) toyId = 'butterfly';
}

function customFile() {
  for (const ext of Object.keys(IMAGE_TYPES)) {
    const file = path.join(ctx.dir, `custom${ext}`);
    if (fs.existsSync(file)) return { file, ext };
  }
  return null;
}

function loadCustom() {
  try {
    const found = customFile();
    if (!found) return false;
    const bytes = fs.readFileSync(found.file);
    customUrl = `data:${IMAGE_TYPES[found.ext]};base64,${bytes.toString('base64')}`;
    return true;
  } catch (error) {
    log.warn('tease', 'Could not load custom toy', { error });
    return false;
  }
}

function clearCustomFiles() {
  try {
    fs.mkdirSync(ctx.dir, { recursive: true });
    for (const name of fs.readdirSync(ctx.dir)) {
      if (name.startsWith('custom')) fs.rmSync(path.join(ctx.dir, name), { force: true });
    }
  } catch (error) {
    log.warn('tease', 'Could not clear custom toy', { error });
  }
}

function sendConfig() {
  if (!win || win.isDestroyed() || !loaded) return;
  win.webContents.send('toy:config', {
    toy: toyId === 'custom' && customUrl ? 'custom' : toyId === 'custom' ? 'butterfly' : toyId,
    customUrl: toyId === 'custom' ? customUrl : '',
  });
}

function setToy(id) {
  if (id === 'custom') {
    if (!customUrl && !loadCustom()) return false;
  } else if (!TOYS.some((t) => t.id === id)) {
    return false;
  }
  toyId = id;
  ctx.writeSettings({ teaseToy: id });
  sendConfig();
  return true;
}

/** 选一个动画文件当玩具。成功返回 true，取消/失败返回 false。 */
async function chooseCustom(owner) {
  const result = await dialog.showOpenDialog(owner || undefined, {
    title: '选择逗猫玩具（GIF / PNG / WebP 动画）',
    properties: ['openFile'],
    filters: [{ name: '图片 / 动画', extensions: ['gif', 'png', 'apng', 'webp', 'jpg', 'jpeg'] }],
  });
  if (result.canceled || !result.filePaths[0]) return false;
  const source = result.filePaths[0];
  const ext = path.extname(source).toLowerCase();
  if (!IMAGE_TYPES[ext]) {
    dialog.showErrorBox('不支持的文件', '请选择 GIF / PNG / APNG / WebP / JPG 文件。');
    return false;
  }
  try {
    const stat = fs.statSync(source);
    if (stat.size > MAX_CUSTOM_BYTES) {
      dialog.showErrorBox('文件太大', '玩具动画请控制在 5 MB 以内。');
      return false;
    }
    clearCustomFiles();
    fs.copyFileSync(source, path.join(ctx.dir, `custom${ext}`));
    customUrl = '';
    return setToy('custom');
  } catch (error) {
    log.error('tease', 'Could not import custom toy', error);
    dialog.showErrorBox('无法使用这个文件', error.message || String(error));
    return false;
  }
}

function removeCustom() {
  clearCustomFiles();
  customUrl = '';
  if (toyId === 'custom') setToy('butterfly');
}

function create(loadPage) {
  if (win && !win.isDestroyed()) return;
  const cursor = screen.getCursorScreenPoint();
  pos = { x: cursor.x, y: cursor.y };
  prevPos = { ...pos };
  lastPlaced = { x: NaN, y: NaN };
  loaded = false;
  win = new BrowserWindow({
    width: SIZE,
    height: SIZE,
    x: Math.round(cursor.x - SIZE / 2),
    y: Math.round(cursor.y - SIZE / 2),
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    fullscreenable: false,
    title: '__elf_toy__',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver', 1);
  win.setIgnoreMouseEvents(true);
  win.webContents.on('did-finish-load', () => {
    loaded = true;
    sendConfig();
    if (win && !win.isDestroyed()) win.showInactive();
  });
  win.on('closed', () => {
    win = null;
    loaded = false;
  });
  loadPage(win);
}

function destroy() {
  if (win && !win.isDestroyed()) win.destroy();
  win = null;
  loaded = false;
}

/** 每帧调用：玩具带点惯性地跟着鼠标，返回当前中心位置和速度（px/s）。 */
function update(dt) {
  const cursor = screen.getCursorScreenPoint();
  // 稍微偏离指针一点，保留指针本身可见。
  const target = { x: cursor.x + 22, y: cursor.y + 18 };
  const k = 1 - Math.exp(-dt * 11);
  pos = { x: pos.x + (target.x - pos.x) * k, y: pos.y + (target.y - pos.y) * k };
  const dist = Math.hypot(pos.x - prevPos.x, pos.y - prevPos.y);
  speed = speed * 0.8 + (dt > 0 ? dist / dt : 0) * 0.2;
  prevPos = { ...pos };
  if (win && !win.isDestroyed()) {
    const x = Math.round(pos.x - SIZE / 2);
    const y = Math.round(pos.y - SIZE / 2);
    if (x !== lastPlaced.x || y !== lastPlaced.y) {
      lastPlaced = { x, y };
      win.setBounds({ x, y, width: SIZE, height: SIZE });
    }
  }
  return { x: pos.x, y: pos.y, speed };
}

module.exports = {
  TOYS,
  init,
  create,
  destroy,
  update,
  setToy,
  chooseCustom,
  removeCustom,
  getToyId: () => toyId,
  hasCustom: () => !!customFile(),
  /** 小猫重新置顶后调用，让玩具仍然盖在小猫上面。 */
  raise: () => {
    if (win && !win.isDestroyed() && win.isVisible()) {
      win.setAlwaysOnTop(true, 'screen-saver', 1);
      win.moveTop();
    }
  },
  isActive: () => !!(win && !win.isDestroyed()),
};
