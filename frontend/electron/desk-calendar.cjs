'use strict';
// 桌面台历（desk-calendar.html）：独立的小窗，默认在主屏幕右下角，可以拖到任意位置。
// 和小猫无关：隐藏小猫不影响台历。默认总在最前面；只有用户在台历右键菜单里取消勾选，
// 它才会像普通窗口一样被别的窗口盖住。
// 设置存在 app-settings.json：deskCalendar（显示）、deskCalendarTop（置顶）、
// deskCalendarOpen（事项是否展开）、deskCalendarPos（收起状态时的左上角）。

const path = require('node:path');
const { BrowserWindow, Menu, powerMonitor, screen } = require('electron');
const { clampToArea } = require('./desk-geometry.cjs');

const WIDTH = 320;
const HEIGHT = 384; // 收起事项时，接近方形
const OPEN_HEIGHT = 644;
const MARGIN = 12;

/** @type {BrowserWindow | null} */
let win = null;
// 展开时如果向下放不下就向上长：这里记窗口上移了多少，收起和记位置时加回来
let lift = 0;
let opts = {
  loadPage: (_w) => {},
  getSettings: () => ({}),
  writeSettings: (_p) => {},
  openPage: (_route) => {},
  monitor: (_w) => {},
};

function init(options) {
  opts = { ...opts, ...options };
  screen.on('display-removed', reposition);
  screen.on('display-metrics-changed', reposition);
  powerMonitor.on('resume', () => setTimeout(raise, 1000));
  powerMonitor.on('unlock-screen', () => setTimeout(raise, 1000));
  if (isEnabled()) create();
}

function isEnabled() {
  return opts.getSettings().deskCalendar !== false;
}

function isOnTop() {
  return opts.getSettings().deskCalendarTop !== false;
}

function isOpen() {
  return opts.getSettings().deskCalendarOpen === true;
}

function size() {
  return { width: WIDTH, height: HEIGHT };
}

/** 由收起时的位置算出当前该用的窗口范围。 */
function boundsFor(pos) {
  lift = 0;
  if (!isOpen()) return { ...pos, ...size() };
  const area = screen.getDisplayMatching({ ...pos, ...size() }).workArea;
  // 屏幕很矮时缩短窗口，事项列表自己滚动
  const height = Math.min(OPEN_HEIGHT, area.height - MARGIN * 2);
  if (pos.y + height > area.y + area.height) {
    const y = Math.max(area.y + MARGIN, pos.y + HEIGHT - height);
    lift = pos.y - y;
  }
  return { x: pos.x, y: pos.y - lift, width: WIDTH, height };
}

function setExpanded(expanded) {
  opts.writeSettings({ deskCalendarOpen: !!expanded });
  reposition();
  return isOpen();
}

function cornerPos() {
  const area = screen.getPrimaryDisplay().workArea;
  const { width, height } = size();
  return { x: area.x + area.width - width - MARGIN, y: area.y + area.height - height - MARGIN };
}

/** 记住的位置（伸出屏幕的部分推回来）；那块屏幕已经不在了（拔了显示器）就回到右下角。 */
function startPos() {
  const saved = opts.getSettings().deskCalendarPos;
  if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
    const bounds = { x: Math.round(saved.x), y: Math.round(saved.y), ...size() };
    const area = screen.getDisplayMatching(bounds).workArea;
    const reachable =
      bounds.x + bounds.width > area.x + 40 && bounds.x < area.x + area.width - 40 &&
      bounds.y >= area.y - 10 && bounds.y < area.y + area.height - 60;
    if (reachable) {
      const { x, y } = clampToArea(bounds, area);
      return { x, y };
    }
  }
  return cornerPos();
}

function reposition() {
  if (win && !win.isDestroyed()) win.setBounds(boundsFor(startPos()));
}

function create() {
  if (win && !win.isDestroyed()) return;
  win = new BrowserWindow({
    ...boundsFor(startPos()),
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: isOnTop(),
    title: '__elf_desk_calendar__',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  const current = win;
  opts.monitor(current);
  current.once('ready-to-show', () => {
    current.showInactive();
    raise();
  });
  keepOnTop(current);
  current.on('moved', () => {
    // 拖到屏幕边上时不让它伸出去，否则那一侧的边框和留白会被切掉
    const bounds = current.getBounds();
    const inside = clampToArea(bounds, screen.getDisplayMatching(bounds).workArea);
    const { x, y } = inside;
    if (x !== bounds.x || y !== bounds.y) current.setBounds(inside);
    opts.writeSettings({ deskCalendarPos: { x, y: y + lift } });
  });
  // Win+D 等把它最小化时恢复
  current.on('minimize', () => setTimeout(() => !current.isDestroyed() && current.restore(), 0));
  // Windows 上右键拖动区域弹的是系统菜单，换成台历自己的菜单
  current.on('system-context-menu', (event) => {
    event.preventDefault();
    showMenu();
  });
  current.on('closed', () => {
    if (win === current) win = null;
  });
  opts.loadPage(current);
}

/**
 * 别的程序或系统（显示桌面、锁屏）可能把置顶状态拿掉，定时补回来。这里不反复 moveTop：
 * 那样会把正开着的托盘菜单盖住（菜单就在右下角），也会和小猫抢最上层。
 */
function keepOnTop(current) {
  const reassert = () => {
    if (current.isDestroyed() || !isOnTop()) return;
    if (current.isMinimized()) current.restore();
    if (!current.isVisible()) current.showInactive();
    current.setAlwaysOnTop(true, 'screen-saver');
  };
  current.on('always-on-top-changed', (_event, onTop) => {
    if (!onTop) setTimeout(reassert, 0);
  });
  const timer = setInterval(reassert, 2000);
  current.on('closed', () => clearInterval(timer));
}

function setEnabled(enabled) {
  opts.writeSettings({ deskCalendar: !!enabled });
  if (enabled) {
    create();
  } else if (win && !win.isDestroyed()) {
    win.destroy();
    win = null;
  }
}

function setOnTop(onTop) {
  opts.writeSettings({ deskCalendarTop: !!onTop });
  if (!win || win.isDestroyed()) return;
  win.setAlwaysOnTop(!!onTop, 'screen-saver');
  if (onTop) win.moveTop();
}

function resetPosition() {
  opts.writeSettings({ deskCalendarPos: null });
  reposition();
}

/** 带到最前面（再次打开程序、唤醒、解锁时）。 */
function raise() {
  if (win && !win.isDestroyed()) win.moveTop();
}

function showMenu() {
  if (!win || win.isDestroyed()) return;
  Menu.buildFromTemplate([
    { label: '🗓️ 打开日历页', click: () => opts.openPage('/calendar') },
    { label: '📋 打开任务列表', click: () => opts.openPage('/tasks') },
    { type: 'separator' },
    { label: '天气设置…', click: () => win?.webContents.send('desk:edit-weather') },
    { label: '总在最前面', type: 'checkbox', checked: isOnTop(), click: (item) => setOnTop(item.checked) },
    { label: '放回右下角', click: resetPosition },
    { label: '收起台历（托盘菜单里可再打开）', click: () => setEnabled(false) },
  ]).popup({ window: win });
}

module.exports = {
  init,
  isEnabled,
  setEnabled,
  isOpen,
  setExpanded,
  raise,
  showMenu,
};
