'use strict';
// 专注时的任务标题小窗（focus-pill.html）。
// 以前标题画在小猫窗口里，小猫走到哪标题跟到哪；现在是单独的置顶小窗，
// 默认在小猫所在屏幕的顶部居中，可以拖动，位置记在 app-settings.json（focusPillPos）。

const { BrowserWindow, screen } = require('electron');

const HEIGHT = 36;
const PAD = 8; // 胶囊两侧留的透明边
const MIN_W = 80;
const MAX_W = 380;

/** @type {BrowserWindow | null} */
let win = null;
let loaded = false;
let state = { active: false, title: '', paused: false };
let hiddenByUser = false;
let opts = {
  loadPage: (_w) => {},
  getSettings: () => ({}),
  writeSettings: (_p) => {},
  anchor: () => null, // 默认放在哪个屏幕：小猫窗口的中心点
};

function init(options) {
  opts = { ...opts, ...options };
}

function text() {
  return `${state.paused ? '⏸' : '🍅'} ${state.title || '专注中'}`;
}

function defaultPos(width) {
  const point = opts.anchor() || screen.getCursorScreenPoint();
  const area = screen.getDisplayNearestPoint(point).workArea;
  return { x: Math.round(area.x + (area.width - width) / 2), y: area.y + 8 };
}

/**
 * 保存的是胶囊顶部中点（宽度随标题变化，按中点对齐）。
 * 如果它已经不在任何屏幕上（拔了显示器），就回到默认位置。
 */
function startPos(width) {
  const saved = opts.getSettings().focusPillPos;
  if (saved && Number.isFinite(saved.cx) && Number.isFinite(saved.y)) {
    const x = Math.round(saved.cx - width / 2);
    const y = Math.round(saved.y);
    const area = screen.getDisplayMatching({ x, y, width, height: HEIGHT }).workArea;
    const inside =
      x + width > area.x + 20 && x < area.x + area.width - 20 &&
      y >= area.y - 4 && y < area.y + area.height - HEIGHT / 2;
    if (inside) return { x, y };
  }
  return defaultPos(width);
}

function create() {
  if (win && !win.isDestroyed()) return;
  loaded = false;
  const width = 240;
  const pos = startPos(width);
  win = new BrowserWindow({
    width,
    height: HEIGHT,
    x: pos.x,
    y: pos.y,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    fullscreenable: false,
    title: '__elf_focus_pill__',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver', 1);
  win.webContents.on('did-finish-load', () => {
    loaded = true;
    render();
  });
  // 用户拖动后记住位置
  win.on('moved', () => {
    if (!win || win.isDestroyed()) return;
    const b = win.getBounds();
    opts.writeSettings({ focusPillPos: { cx: b.x + b.width / 2, y: b.y } });
  });
  win.on('closed', () => {
    win = null;
    loaded = false;
  });
  opts.loadPage(win);
}

async function render() {
  if (!win || win.isDestroyed() || !loaded) return;
  let contentW = 200;
  try {
    contentW = await win.webContents.executeJavaScript(`window.setPill(${JSON.stringify(text())})`);
  } catch {
    /* 页面还没准备好时下次再说 */
  }
  if (!win || win.isDestroyed()) return;
  const width = Math.min(MAX_W, Math.max(MIN_W, (Number(contentW) || 200) + PAD * 2));
  const b = win.getBounds();
  const centerX = b.x + b.width / 2;
  win.setBounds({ x: Math.round(centerX - width / 2), y: b.y, width, height: HEIGHT });
  if (state.active && !hiddenByUser) {
    if (!win.isVisible()) win.showInactive();
    win.setAlwaysOnTop(true, 'screen-saver', 1);
  }
}

function sync() {
  if (state.active && !hiddenByUser) {
    if (!win || win.isDestroyed()) create();
    else render();
  } else if (win && !win.isDestroyed()) {
    win.destroy();
    win = null;
  }
}

function setFocus(active, title) {
  state = { ...state, active: !!active, title: title || '' };
  if (!active) state.paused = false;
  sync();
}

function setPaused(paused) {
  if (state.paused === !!paused) return;
  state.paused = !!paused;
  if (state.active) render();
}

/** 用户隐藏小猫时标题也一起藏起来。 */
function setHidden(hidden) {
  hiddenByUser = !!hidden;
  sync();
}

function raise() {
  if (win && !win.isDestroyed() && win.isVisible()) {
    win.setAlwaysOnTop(true, 'screen-saver', 1);
    win.moveTop();
  }
}

function destroy() {
  if (win && !win.isDestroyed()) win.destroy();
  win = null;
}

module.exports = {
  init,
  setFocus,
  setPaused,
  setHidden,
  raise,
  destroy,
};
