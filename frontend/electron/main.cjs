const {
  app,
  BrowserWindow,
  ipcMain,
  screen,
  Menu,
  shell,
  dialog,
  powerMonitor,
  protocol,
  net,
  globalShortcut,
  Tray,
} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const log = require('./logger.cjs');
const dataStore = require('./data-store.cjs');
const ai = require('./ai.cjs');
const figures = require('./figures.cjs');
const figureFood = require('./figure-food.cjs');
const { migrateThemes, legacyThemeToFigureId } = require('./figure-migrate.cjs');
const { TRIGGERS, MAX_ZIP_BYTES } = require('./figure-schema.cjs');
const FIGURE_SLOTS = require('./figure-slots.json');
const roam = require('./pet-roam.cjs');
const toy = require('./tease-toy.cjs');
const focusPill = require('./focus-pill.cjs');
const deskCalendar = require('./desk-calendar.cjs');
const { createWeather } = require('./weather.cjs');
const outlook = require('./outlook.cjs');

// 测试 / 排查用：ELF_USER_DATA_DIR 指向另一个用户数据文件夹（必须在 ready 和单实例锁之前设置）。
const USER_DATA_OVERRIDE = process.env.ELF_USER_DATA_DIR ? path.resolve(process.env.ELF_USER_DATA_DIR) : '';
if (USER_DATA_OVERRIDE) {
  fs.mkdirSync(USER_DATA_OVERRIDE, { recursive: true });
  app.setPath('userData', USER_DATA_OVERRIDE);
}

// 用户角色的文件通过 elf-figure:// 协议加载，协议必须在 ready 之前注册。
figures.registerScheme(protocol);

// In dev we load the Vite dev server (VITE_DEV_SERVER_URL is set by the
// `electron:dev` script); otherwise we load the built files from dist/.
const DEV_URL = process.env.VITE_DEV_SERVER_URL || '';
const isDev = !!DEV_URL;
const DIST = path.join(__dirname, '..', 'dist');

/** @type {BrowserWindow | null} */
let petWindow = null;
/** @type {BrowserWindow | null} */
let mainWindow = null;

const hasSingleInstanceLock = app.requestSingleInstanceLock();

const PREVIEW_ACTION_MS = 6500;
// 旧库存等宠物页上报旧主题选择，最多等这么久，之后归到内置 cat。
const LEGACY_INVENTORY_TIMEOUT_MS = 30_000;
const ACTION_ID_RE = /^[A-Za-z0-9_-]{1,32}$/;
const SLOT_IDS = FIGURE_SLOTS.slots.map((s) => s.id);
const TRIGGER_LABELS = {
  pomodoro: '番茄钟倒计时走完并写下工作记录',
  task: '完成一个任务',
  sprint: '结束一个 Sprint',
};

// ---------- 应用设置（userData/app-settings.json） ----------
let settingsFile = '';

function readSettings() {
  try {
    return JSON.parse(fs.readFileSync(settingsFile, 'utf8')) || {};
  } catch {
    return {};
  }
}

function writeSettings(patch) {
  try {
    const next = { ...readSettings(), ...patch };
    fs.writeFileSync(settingsFile, JSON.stringify(next, null, 2), 'utf8');
  } catch (error) {
    log.error('settings', 'Could not write app settings', { settingsFile, error });
  }
}

// ---------- 开机自动启动 ----------
// 只有打包后的 exe 才注册：开发模式下注册的会是 node_modules 里的 electron.exe，
// 开机时只会打开一个空的 Electron 欢迎页。
// portable 版运行时会被解压到临时目录，process.execPath 指向临时文件，
// 必须注册 electron-builder 提供的原始 exe 路径。
function autoLaunchTarget() {
  return {
    path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath,
    args: ['--autostart'],
  };
}

function isAutoLaunchSupported() {
  return app.isPackaged && process.platform !== 'linux';
}

function isAutoLaunchEnabled() {
  if (!isAutoLaunchSupported()) return false;
  return app.getLoginItemSettings(autoLaunchTarget()).openAtLogin;
}

function setAutoLaunch(enabled) {
  writeSettings({ autoLaunch: enabled });
  if (!isAutoLaunchSupported()) {
    log.info('auto-launch', 'Skipped (only available in the packaged app)', { enabled });
    return;
  }
  const target = autoLaunchTarget();
  app.setLoginItemSettings({ openAtLogin: enabled, ...target });
  log.info('auto-launch', 'Login item updated', { enabled, ...target });
}

// 默认开启；用户在菜单里关掉后记住选择。
// 每次启动先检查当前 exe（路径 + 参数）是否已注册为开机启动，没有才注册；
// exe 换了位置时旧记录对不上，也会被当成“未注册”重新写入。
function initAutoLaunch() {
  if (readSettings().autoLaunch === false) {
    log.info('auto-launch', 'Disabled by user, not registering');
    return;
  }
  if (!isAutoLaunchSupported()) {
    log.info('auto-launch', 'Skipped (only available in the packaged app)');
    return;
  }

  const target = autoLaunchTarget();
  let current;
  try {
    current = app.getLoginItemSettings(target);
  } catch (error) {
    log.error('auto-launch', 'Could not read login item settings', { error });
  }

  if (current?.openAtLogin) {
    log.info('auto-launch', 'Already registered', {
      ...target,
      executableWillLaunchAtLogin: current.executableWillLaunchAtLogin,
    });
    // Windows 任务管理器「启动」页里被用户禁用时，注册表项仍在但不会启动；尊重用户选择，只记日志。
    if (process.platform === 'win32' && current.executableWillLaunchAtLogin === false) {
      log.warn('auto-launch', 'Registered but disabled in Task Manager startup apps');
    }
    return;
  }

  log.info('auto-launch', 'Not registered yet, registering now', target);
  try {
    setAutoLaunch(true);
    const after = app.getLoginItemSettings(target);
    if (!after.openAtLogin) {
      log.warn('auto-launch', 'Registration did not take effect', { ...target, after });
    }
  } catch (error) {
    log.error('auto-launch', 'Could not register login item', { ...target, error });
  }
}

// ---------- 每日规划 ----------
// 主进程只负责在“可能是新的一天”的时机通知页面检查（开机由页面自己检查）。
// 页面判断今天是否已经规划过，需要时自己弹出规划窗口并请求显示主窗口。
function requestPlanCheck(reason) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  log.info('daily-plan', 'Plan check requested', { reason });
  mainWindow.webContents.send('plan:check', { reason });
}

// 右键菜单打开某个页面：显示主窗口并让页面跳到对应路由（HashRouter）。
function openPage(route) {
  log.info('main-window', 'Open page requested', { route });
  showMainWindow();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('app:navigate', route);
  }
}

// 不在这里显示主窗口：页面要先判断窗口原本是否隐藏（决定规划弹窗是否单独显示、
// 关闭后是否收起），再自己调用 appAPI.showMain()。
function openPlanner() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('plan:open');
  }
}

// 任务搜索：同规划一样由页面判断窗口原本是否隐藏，再自己显示窗口。
function openSearch() {
  log.info('main-window', 'Task search requested');
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('search:open');
  }
}

function initDailyPlanTriggers() {
  // 唤醒/解锁后稍等一会儿，等网络、显示器和窗口都恢复。
  powerMonitor.on('resume', () => setTimeout(() => requestPlanCheck('resume'), 3000));
  powerMonitor.on('unlock-screen', () =>
    setTimeout(() => requestPlanCheck('unlock-screen'), 1500),
  );
  // 一直不关机/不睡眠的电脑：每分钟检查一次，但只在用户正在使用电脑时提醒，
  // 免得半夜跨天时弹窗没人看。
  setInterval(() => {
    if (powerMonitor.getSystemIdleTime() < 120) requestPlanCheck('tick');
  }, 60_000);
}

function loadRoute(win, htmlFile) {
  log.info('navigation', 'Loading renderer entry', { htmlFile, isDev });
  if (isDev) {
    win.loadURL(`${DEV_URL}/${htmlFile}`).catch((error) =>
      log.error('navigation', 'Failed to load development URL', { htmlFile, error }),
    );
  } else {
    win.loadFile(path.join(DIST, htmlFile)).catch((error) =>
      log.error('navigation', 'Failed to load packaged file', { htmlFile, error }),
    );
  }
}

function monitorWindow(win, name, htmlFile) {
  // 自动恢复：30 秒内最多尝试 3 次，避免开发服务器没起来时无限重载。
  let recoveries = 0;
  let lastRecoveryAt = 0;
  const recover = (reason) => {
    if (!htmlFile || win.isDestroyed()) return;
    if (Date.now() - lastRecoveryAt > 30_000) recoveries = 0;
    if (recoveries >= 3) return;
    recoveries += 1;
    lastRecoveryAt = Date.now();
    log.warn(name, reason, { htmlFile, attempt: recoveries });
    setTimeout(() => {
      if (!win.isDestroyed()) loadRoute(win, htmlFile);
    }, 500);
  };

  log.info(name, 'Window created', {
    id: win.id,
    bounds: win.getBounds(),
    visible: win.isVisible(),
  });

  win.on('show', () => log.info(name, 'Window shown'));
  win.on('hide', () => log.info(name, 'Window hidden'));
  win.on('closed', () => log.info(name, 'Window closed'));
  win.on('unresponsive', () => log.warn(name, 'Window became unresponsive'));
  win.on('responsive', () => log.info(name, 'Window became responsive'));

  win.webContents.on('did-finish-load', () =>
    log.info(name, 'Renderer finished loading', { url: win.webContents.getURL() }),
  );
  win.webContents.on('did-navigate', (_event, url) =>
    log.info(name, 'Renderer navigated', { url }),
  );
  win.webContents.on('did-navigate-in-page', (_event, url, isMainFrame) =>
    log.info(name, 'Renderer navigated in page', { url, isMainFrame }),
  );
  win.webContents.on(
    'did-fail-load',
    (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      log.error(name, 'Renderer failed to load', {
        errorCode,
        errorDescription,
        validatedURL,
        isMainFrame,
      });
      // 主框架加载失败（例如误跳到 file:///C:/tomato）会留下白屏，回到入口页。
      // -3 (ERR_ABORTED) 只是被新的导航打断，不需要处理。
      if (isMainFrame && errorCode !== -3) recover('Recovering from failed load');
    },
  );
  win.webContents.on('render-process-gone', (_event, details) => {
    log.error(name, 'Renderer process exited', details);
    // 渲染进程崩溃后窗口会一直白屏，自动重新加载入口页恢复。
    if (details.reason !== 'clean-exit') recover('Reloading renderer after crash');
  });
  win.webContents.on('console-message', (event) => {
      const details = {
        level: event.level,
        message: event.message,
        lineNumber: event.lineNumber,
        sourceId: event.sourceId,
      };
      const level = String(details.level).toLowerCase();
      if (level === 'error') {
        log.error(`${name}:renderer`, 'Console message', details);
      } else if (level === 'warning' || level === 'warn') {
        log.warn(`${name}:renderer`, 'Console message', details);
      } else {
        log.info(`${name}:renderer`, 'Console message', details);
      }
    });
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 780,
    minWidth: 640,
    minHeight: 480,
    show: false,
    title: '时间管理小精灵',
    backgroundColor: '#f9fafb',
    // 不显示 File/Edit/View 菜单栏（按 Alt 仍可临时呼出）
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      // Keep the pomodoro timer accurate even while the window is hidden.
      backgroundThrottling: false,
    },
  });

  monitorWindow(mainWindow, 'main-window', 'index.html');

  loadRoute(mainWindow, 'index.html');

  // Windows 注销/关机：放行关闭，否则下面的“关闭即隐藏”会挡住关机。
  mainWindow.on('session-end', () => {
    log.info('app', 'Windows session ending; allowing quit');
    app.isQuitting = true;
  });

  // Closing the main window just hides it — the pet keeps living on the desktop.
  mainWindow.on('close', (event) => {
    if (!app.isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  // The app uses some `target="_blank"` links for internal routes. Keep those
  // navigations inside the main window instead of spawning blank windows.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(DEV_URL) || url.startsWith('file://')) {
      mainWindow.show();
      mainWindow.loadURL(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });
}

function createPetWindow() {
  const { width: screenW, height: screenH } =
    screen.getPrimaryDisplay().workAreaSize;
  const petW = 240;
  const petH = 240;

  petWindow = new BrowserWindow({
    width: petW,
    height: petH,
    x: screenW - petW - 24,
    y: screenH - petH - 12,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    fullscreenable: false,
    // 不抢键盘焦点，否则主窗口里任务标题输入框会打不出字
    focusable: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  monitorWindow(petWindow, 'pet-window');
  // 宠物页每次加载完（含崩溃后重新加载）都给它当前角色。
  petWindow.webContents.on('did-finish-load', sendFigureToPet);

  // 自由活动引擎：直接给小猫页面发动作，不走带日志的 sendPetState（每秒几十次）。
  roam.init(petWindow, {
    send: (view) => {
      if (petWindow && !petWindow.isDestroyed()) petWindow.webContents.send('pet:state', view);
    },
    loadToyPage: (win) => loadToyPage(win),
  });
  roam.setLevel(readSettings().roamLevel || 'normal');
  roam.setRoam(readSettings().roamEnabled !== false);

  // Keep the pet above normal windows (incl. most full-screen apps).
  petWindow.setAlwaysOnTop(true, 'screen-saver');
  keepPetOnTop();

  // PET_FAST shortens the playful cooldown (for demos/tests).
  const fast = !!process.env.PET_FAST;
  if (isDev) {
    petWindow.loadURL(`${DEV_URL}/pet.html${fast ? '?fast' : ''}`);
  } else {
    petWindow.loadFile(path.join(DIST, 'pet.html'), fast ? { search: 'fast' } : undefined);
  }
}

// 用户主动隐藏小猫（菜单 / Ctrl+Alt+P）。只有这时小猫才不显示；不写入设置，重启后照常出现。
let petHiddenByUser = false;
let petTopTimer = null;
let petMenuOpen = false;

/**
 * 小猫一直在最前面：Windows 上别的置顶程序、任务栏、“显示桌面”(Win+D)、锁屏 / 睡眠
 * 之后，置顶窗口有时会被压到后面或被最小化，所以除了创建时设置一次，还定时重新置顶，
 * 并在被最小化 / 隐藏时恢复（用户自己隐藏的除外）。
 */
function keepPetOnTop() {
  const win = petWindow;
  if (!win) return;
  const reassert = () => {
    // 右键菜单开着时不动，免得小猫盖住菜单。
    if (!win || win.isDestroyed() || petHiddenByUser || petMenuOpen) return;
    if (win.isMinimized()) win.restore();
    if (!win.isVisible()) win.showInactive();
    win.setAlwaysOnTop(true, 'screen-saver');
    win.moveTop();
    toy.raise();
    focusPill.raise();
  };
  win.on('minimize', () => setTimeout(reassert, 0));
  win.on('hide', () => setTimeout(reassert, 0));
  win.on('always-on-top-changed', (_e, onTop) => {
    if (!onTop) setTimeout(reassert, 0);
  });
  powerMonitor.on('resume', () => setTimeout(reassert, 1000));
  powerMonitor.on('unlock-screen', () => setTimeout(reassert, 1000));
  clearInterval(petTopTimer);
  petTopTimer = setInterval(reassert, 2000);
  win.on('closed', () => clearInterval(petTopTimer));
}

function setPetHidden(hidden) {
  if (!petWindow || petWindow.isDestroyed()) return;
  petHiddenByUser = !!hidden;
  focusPill.setHidden(petHiddenByUser);
  log.info('pet', hidden ? 'Pet hidden by user' : 'Pet shown by user');
  if (hidden) {
    if (roam.isTeasing()) roam.stopTease();
    petWindow.hide();
  } else {
    petWindow.showInactive();
    petWindow.setAlwaysOnTop(true, 'screen-saver');
    petWindow.moveTop();
  }
}

// 菜单项：桌面台历开关（和小猫的显示 / 隐藏互不影响）
function deskCalendarMenuItem() {
  return {
    label: '📆 桌面台历',
    type: 'checkbox',
    checked: deskCalendar.isEnabled(),
    click: (item) => deskCalendar.setEnabled(item.checked),
  };
}

// ---------- 任务栏托盘图标（屏幕右下角）----------
/** @type {Tray | null} */
let tray = null;

function trayMenu() {
  return Menu.buildFromTemplate([
    { label: '打开主界面', click: showMainWindow },
    { type: 'separator' },
    { label: '📅 规划今天', click: openPlanner },
    { label: '🔍 搜索任务', click: openSearch },
    { label: '📋 任务列表', click: () => openPage('/tasks') },
    { label: '🍅 番茄钟', click: () => openPage('/tomato') },
    { label: '🗓️ 日历', click: () => openPage('/calendar') },
    { label: '📊 统计', click: () => openPage('/statistics') },
    { label: '⏱️ vtime 清单', click: () => openPage('/vtime') },
    { type: 'separator' },
    deskCalendarMenuItem(),
    { label: '角色', submenu: figureSubmenu() },
    feedMenuItem(activeFigure()),
    {
      label: petHiddenByUser ? `🐱 显示${figureNoun()}` : `🙈 隐藏${figureNoun()}`,
      click: () => setPetHidden(!petHiddenByUser),
    },
    { type: 'separator' },
    {
      label: '退出',
      click: () => {
        log.info('app', 'Quit requested from tray');
        app.isQuitting = true;
        app.quit();
      },
    },
  ]);
}

function createTray() {
  if (tray) return;
  try {
    tray = new Tray(path.join(__dirname, 'app-icon.ico'));
  } catch (error) {
    log.error('tray', 'Could not create tray icon', error);
    return;
  }
  tray.setToolTip('时间管理小精灵');
  // 左键：打开 / 收起主界面；右键：菜单（每次重新生成，角色、库存和「显示 / 隐藏」才是最新的）
  tray.on('click', toggleMainWindow);
  tray.on('right-click', () => tray && tray.popUpContextMenu(trayMenu()));
}

function loadToyPage(win) {
  if (isDev) {
    win.loadURL(`${DEV_URL}/toy.html`).catch((error) =>
      log.error('navigation', 'Failed to load toy page', { error }),
    );
  } else {
    win.loadFile(path.join(DIST, 'toy.html')).catch((error) =>
      log.error('navigation', 'Failed to load toy page', { error }),
    );
  }
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  // Windows 不允许后台程序抢焦点时，至少让任务栏图标闪烁提醒。
  if (!mainWindow.isFocused()) mainWindow.flashFrame(true);
}

function toggleMainWindow() {
  if (!mainWindow) return;
  if (mainWindow.isVisible()) {
    log.info('main-window', 'Toggle requested: hide');
    mainWindow.hide();
  } else {
    log.info('main-window', 'Toggle requested: show');
    mainWindow.show();
    mainWindow.focus();
  }
}

function sendPetState(state) {
  log.info('pet-state', 'Sending state to pet renderer', state);
  if (petWindow && !petWindow.isDestroyed()) {
    petWindow.webContents.send('pet:state', state);
  }
}

let petScale = 0.5;
// 番茄钟是否在专注（专注时小猫不乱跑、不逗猫）
let petFocusActive = false;

function petToast(text) {
  sendPetState({ type: 'toast', text });
}

function toggleTease() {
  if (roam.isTeasing()) {
    roam.stopTease();
    return;
  }
  if (petFocusActive) {
    petToast(`专注中，先不逗${figureNoun()}啦 🍅`);
    return;
  }
  roam.startTease();
}

function setRoamEnabled(enabled) {
  writeSettings({ roamEnabled: !!enabled });
  roam.setRoam(!!enabled);
}

// ---------- 角色（figure） ----------
// 当前角色 id 存在 app-settings.json 的 figureId；不存在（被删 / 换了数据文件夹）时回退到内置 cat。
let lastSelectedFigureId = '';
let legacyInventoryTimer = null;

function figuresBuiltinDir() {
  return isDev ? path.join(__dirname, '..', 'public', 'figures') : path.join(DIST, 'figures');
}

function figureFoodFile(root) {
  return path.join(root, 'figures', 'figure-food.json');
}

/** @returns {{ id: string, name: string, version: string, builtin: boolean, figure: any, baseUrl: string } | null} */
function activeFigure() {
  return figures.get(figures.resolveId(readSettings().figureId));
}

function figureNoun() {
  const info = activeFigure();
  return info ? info.figure.texts.noun : '小猫';
}

function sendToMainWindow(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

// 角色信息很大，不走带完整日志的 sendPetState。
function sendFigureToPet() {
  const info = activeFigure();
  if (!info) return;
  log.info('pet-state', 'Sending figure to pet renderer', { id: info.id, version: info.version });
  if (petWindow && !petWindow.isDestroyed()) petWindow.webContents.send('pet:state', { type: 'figure', info });
}

/** 把当前角色发给宠物；选中的角色变了（切换 / 删除后回退）时告诉主窗口。 */
function syncSelectedFigure() {
  sendFigureToPet();
  const id = figures.resolveId(readSettings().figureId);
  if (id !== lastSelectedFigureId) {
    lastSelectedFigureId = id;
    sendToMainWindow('figures:selected-changed', id);
  }
}

function notifyFiguresChanged() {
  sendPetState({ type: 'figures-changed' });
  sendToMainWindow('figures:changed');
  syncSelectedFigure();
}

/** figures.cjs 的事件：安装、修改（含外部改 figure.json）、错误。 */
function onFiguresEvent(evt) {
  if (evt.type === 'error') {
    if (evt.message) petToast(evt.message);
    return;
  }
  if (evt.type === 'installed') {
    const info = figures.get(evt.id);
    if (info) petToast(`已安装角色 ${info.name} ${info.version}`);
  }
  notifyFiguresChanged();
}

function selectFigure(id) {
  const info = figures.get(String(id || ''));
  if (!info) {
    log.warn('figures', 'Select ignored: unknown figure', { id });
    return;
  }
  writeSettings({ figureId: info.id });
  log.info('figures', 'Figure selected', { id: info.id });
  syncSelectedFigure();
}

function dialogOwner(event) {
  const win = event ? BrowserWindow.fromWebContents(event.sender) : null;
  if (win && !win.isDestroyed()) return win;
  return mainWindow && mainWindow.isVisible() ? mainWindow : petWindow;
}


async function importFigureZip(owner) {
  const result = await dialog.showOpenDialog(owner, {
    title: '导入角色包',
    buttonLabel: '导入',
    filters: [{ name: '角色包', extensions: ['zip'] }],
    properties: ['openFile'],
  });
  if (result.canceled || !result.filePaths[0]) return null;
  const file = result.filePaths[0];
  try {
    const stat = await fs.promises.stat(file);
    if (stat.size > MAX_ZIP_BYTES) throw new Error('角色包太大（超过 200 MB）');
    const info = figures.installZip(new Uint8Array(await fs.promises.readFile(file)));
    log.info('figures', 'Figure imported', { file, id: info && info.id });
    return info;
  } catch (error) {
    log.error('figures', 'Figure import failed', { file, error });
    petToast(error.message || String(error));
    return null;
  }
}

async function exportFigureZip(id, owner) {
  const info = figures.get(String(id || ''));
  if (!info) return null;
  const safeVersion = String(info.version).replace(/[\\/:*?"<>|\s]/g, '_');
  const result = await dialog.showSaveDialog(owner, {
    title: '导出角色包',
    defaultPath: path.join(app.getPath('downloads'), `${info.id}-${safeVersion}.zip`),
    filters: [{ name: '角色包', extensions: ['zip'] }],
  });
  if (result.canceled || !result.filePath) return null;
  try {
    await fs.promises.writeFile(result.filePath, figures.exportZip(info.id));
    log.info('figures', 'Figure exported', { id: info.id, file: result.filePath });
    return result.filePath;
  } catch (error) {
    log.error('figures', 'Figure export failed', { id: info.id, error });
    petToast(error.message || String(error));
    return null;
  }
}

function openFiguresFolder(id) {
  let dir;
  try {
    dir = figures.folder(id);
  } catch (error) {
    petToast(error.message || String(error));
    return;
  }
  log.info('figures', 'Open figures folder requested', { dir });
  shell.openPath(dir).then((errorMessage) => {
    if (errorMessage) log.error('figures', 'Could not open figures folder', { dir, errorMessage });
  });
}

/** 预览当前角色的一个动作（或情境）。kind 不给时：先按动作找，再按情境找。 */
function previewFigure(id, kind) {
  const info = activeFigure();
  if (!info || typeof id !== 'string' || !ACTION_ID_RE.test(id)) return;
  const k =
    kind || (Object.hasOwn(info.figure.actions, id) ? 'action' : SLOT_IDS.includes(id) ? 'slot' : '');
  if (!k) return;
  roam.hold(PREVIEW_ACTION_MS);
  sendPetState({ type: 'preview', kind: k, id });
}

function servingsLeft(food, inventory) {
  const e = inventory.foods.find((f) => f.id === food.id);
  return e ? e.servings + e.units * food.servingsPerUnit : 0;
}

function feedFigure(foodId) {
  const info = activeFigure();
  if (!info) return;
  const food = info.figure.foods.find((f) => f.id === foodId);
  if (!food) return;
  if (!figureFood.consume(info.figure, foodId)) {
    petToast(food.toastEmpty);
    return;
  }
  roam.hold(food.eatSeconds * 1000 + 500);
  const inventory = figureFood.snapshot(info.figure);
  log.info('figure-food', 'Fed the figure', { figureId: info.id, foodId });
  sendPetState({ type: 'feed', foodId, inventory });
}

function legacyThemesRoot() {
  return path.join(app.getPath('userData'), 'pet-themes');
}

/**
 * 旧 cat-food.json 的库存归到宠物页上报的旧主题对应的角色（30 秒没上报就归到 cat）。
 * 只看本机的 pendingLegacyInventory（app-settings.json，每台电脑一份）；导入成功后
 * cat-food.json 改名为 cat-food.json.imported，所以设置被清掉也不会重复导入，
 * 而共用数据文件夹的另一台电脑仍会导入它自己的 cat-food.json。
 */
function finishLegacyInventory(themeId) {
  clearTimeout(legacyInventoryTimer);
  legacyInventoryTimer = null;
  if (!readSettings().pendingLegacyInventory) return;
  const legacyId = legacyThemeToFigureId(themeId);
  // 旧主题这次没迁移成功（pet-themes 还在）：自定义主题对应的角色还不存在，或者没等到上报，
  // 都先不归到 cat，下次启动迁移重试后再处理。
  const migrationPending = fs.existsSync(legacyThemesRoot());
  if (migrationPending && (!themeId || (legacyId !== 'cat' && !figures.get(legacyId)))) {
    log.warn('figure-food', 'Legacy inventory kept pending until the old theme is migrated', { themeId });
    return;
  }
  const figureId = figures.resolveId(legacyId);
  const legacyFile = path.join(app.getPath('userData'), 'cat-food.json');
  const result = figureFood.importLegacyFile(legacyFile, figureId);
  log.info('figure-food', 'Legacy inventory handled', { themeId, figureId, result });
  if (result === 'retry') return;
  const patch = { pendingLegacyInventory: false };
  if (!readSettings().figureId) patch.figureId = figureId;
  writeSettings(patch);
  syncSelectedFigure();
}

/** 启动：角色仓库 → 一次性迁移旧主题 → 库存。 */
function initFigures(dataRoot) {
  const builtinDir = figuresBuiltinDir();
  figures.init({ builtinDir, root: dataRoot, protocol, net, onChange: onFiguresEvent });
  if (!readSettings().figuresMigrated) {
    const oldRoot = legacyThemesRoot();
    try {
      const { migrated } = migrateThemes({
        oldRoot,
        figuresRoot: path.join(dataRoot, 'figures'),
        catDir: path.join(builtinDir, 'cat'),
        log: { warn: (message) => log.warn('figure-migrate', String(message)) },
      });
      log.info('figure-migrate', 'Old custom themes migrated', { migrated });
      if (migrated.length > 0) figures.setRoot(dataRoot);
    } catch (error) {
      log.error('figure-migrate', 'Theme migration failed', { error });
    }
    const patch = {};
    // 只有旧目录不在了（本来就没有，或全部成功后已改名为 .migrated）才算迁移完成；
    // 否则下次启动重试失败的主题（已迁移的会跳过）。
    if (!fs.existsSync(oldRoot)) patch.figuresMigrated = 1;
    else log.warn('figure-migrate', 'Some themes were not migrated; will retry on next start', { oldRoot });
    // 旧库存只等一次宠物页上报，不受主题迁移失败影响。
    if (readSettings().pendingLegacyInventory === undefined) patch.pendingLegacyInventory = true;
    if (Object.keys(patch).length > 0) writeSettings(patch);
  }
  figureFood.init(figureFoodFile(dataRoot));
  lastSelectedFigureId = figures.resolveId(readSettings().figureId);
  if (readSettings().pendingLegacyInventory) {
    legacyInventoryTimer = setTimeout(() => finishLegacyInventory(''), LEGACY_INVENTORY_TIMEOUT_MS);
  }
}

/** 数据文件夹换了：角色和库存跟过去（copyMissingTree 已经把 figures/ 复制过去）。 */
function moveFiguresToRoot(dataRoot) {
  try {
    figures.setRoot(dataRoot);
    figureFood.setFile(figureFoodFile(dataRoot));
  } catch (error) {
    log.error('figures', 'Could not switch figures to the new data folder', { dataRoot, error });
  }
  notifyFiguresChanged();
}

// ---------- 菜单里和角色有关的部分（宠物右键菜单、托盘共用） ----------
function figureSubmenu() {
  const currentId = figures.resolveId(readSettings().figureId);
  return [
    ...figures.list().map((f) => ({
      label: f.name,
      type: 'radio',
      checked: f.id === currentId,
      click: () => selectFigure(f.id),
    })),
    { type: 'separator' },
    { label: '📦 导入角色包…', click: () => importFigureZip(dialogOwner()) },
    { label: '📂 打开角色文件夹', click: () => openFiguresFolder() },
    { label: '🎨 编辑角色…', click: () => openPage('/figures') },
  ];
}

function feedMenuItem(info) {
  if (!info) return { label: '🍖 喂猫', enabled: false };
  const { foods, texts } = info.figure;
  if (foods.length === 0) {
    return { label: texts.feedMenu, submenu: [{ label: '（这个角色没有食物）', enabled: false }] };
  }
  const inventory = figureFood.snapshot(info.figure);
  const earnLines = foods.flatMap((food) =>
    food.earnedBy.map((e) => ({
      label: `${TRIGGER_LABELS[e.trigger]} → ${food.name} ×${e.amount}`,
      enabled: false,
    })),
  );
  return {
    label: texts.feedMenu,
    submenu: [
      ...foods.map((food) => ({
        label: `${food.emoji} 喂${food.name}（剩 ${servingsLeft(food, inventory)} 次）`,
        click: () => feedFigure(food.id),
      })),
      ...(earnLines.length > 0 ? [{ type: 'separator' }, ...earnLines] : []),
    ],
  };
}

function previewSubmenu(info) {
  const actions = info
    ? Object.entries(info.figure.actions).map(([id, a]) => ({
        label: a.name === id ? id : `${a.name}（${id}）`,
        click: () => previewFigure(id, 'action'),
      }))
    : [];
  const slots = FIGURE_SLOTS.groups.map((g) => ({
    label: g.name,
    submenu: FIGURE_SLOTS.slots
      .filter((slot) => slot.group === g.id)
      .map((slot) => ({ label: slot.name, click: () => previewFigure(slot.id, 'slot') })),
  }));
  return [...(actions.length > 0 ? [...actions, { type: 'separator' }] : []), ...slots];
}

function showPetMenu() {
  log.info('pet-menu', 'Opening context menu');
  const figureInfo = activeFigure();
  const noun = figureInfo ? figureInfo.figure.texts.noun : '小猫';
  const template = [
    { label: '📅 规划今天', click: openPlanner },
    { label: '🔍 搜索任务', click: openSearch },
    { label: '📋 任务列表', click: () => openPage('/tasks') },
    { label: '🍅 番茄钟', click: () => openPage('/tomato') },
    { label: '🗓️ 日历', click: () => openPage('/calendar') },
    { label: '📊 统计', click: () => openPage('/statistics') },
    { label: '⏱️ vtime 清单', click: () => openPage('/vtime') },
    deskCalendarMenuItem(),
    { type: 'separator' },
    {
      label: '🐾 自由活动（吸附窗口跑动）',
      type: 'checkbox',
      checked: roam.isRoaming(),
      click: (item) => setRoamEnabled(item.checked),
    },
    {
      label: '活动频率',
      submenu: [
        ['calm', '安静（偶尔动一下）'],
        ['normal', '适中（默认）'],
        ['lively', '活跃'],
      ].map(([id, name]) => ({
        label: name,
        type: 'radio',
        checked: roam.getLevel() === id,
        click: () => {
          writeSettings({ roamLevel: id });
          roam.setLevel(id);
        },
      })),
    },
    {
      label: figureInfo ? figureInfo.figure.texts.teaseMenu : '🦋 逗猫模式',
      submenu: [
        {
          label: `${roam.isTeasing() ? '结束' : '开始'}逗${noun}（Ctrl+Alt+T）`,
          click: toggleTease,
        },
        { type: 'separator' },
        ...toy.TOYS.map((t) => ({
          label: t.name,
          type: 'radio',
          checked: toy.getToyId() === t.id,
          click: () => toy.setToy(t.id),
        })),
        {
          label: '🖼️ 自定义动画…',
          type: 'radio',
          checked: toy.getToyId() === 'custom',
          click: () => {
            toy.chooseCustom(mainWindow && mainWindow.isVisible() ? mainWindow : petWindow);
          },
        },
        { label: '清除自定义玩具', enabled: toy.hasCustom(), click: () => toy.removeCustom() },
      ],
    },
    feedMenuItem(figureInfo),
    { type: 'separator' },
    { label: '角色', submenu: figureSubmenu() },
    {
      label: '大小',
      submenu: [0.3, 0.4, 0.5, 0.75, 1, 1.5].map((v) => ({
        label: `${Math.round(v * 100)}%${v === 0.5 ? '（默认）' : ''}`,
        type: 'radio',
        checked: v === petScale,
        click: () => {
          petScale = v;
          sendPetState({ type: 'scale', scale: v });
        },
      })),
    },
    { label: '预览动作', submenu: previewSubmenu(figureInfo) },
    { type: 'separator' },
    {
      label: '打开运行日志',
      click: async () => {
        const logPath = log.getLogPath();
        log.info('logging', 'Open runtime log requested', { logPath });
        const errorMessage = await shell.openPath(logPath);
        if (errorMessage) {
          log.error('logging', 'Could not open runtime log', { logPath, errorMessage });
          shell.showItemInFolder(logPath);
        } else {
          log.info('logging', 'Runtime log opened successfully', { logPath });
        }
      },
    },
    {
      label: '打开数据文件夹',
      click: () => {
        const dataRoot = dataStore.getDataRoot();
        log.info('data', 'Open data folder requested', { dataRoot });
        shell.openPath(dataRoot).then((errorMessage) => {
          if (errorMessage) {
            log.error('data', 'Could not open data folder', { dataRoot, errorMessage });
          }
        });
      },
    },
    {
      label: '选择数据文件夹…',
      click: async () => {
        const currentRoot = dataStore.getDataRoot();
        const ownerWindow =
          mainWindow && mainWindow.isVisible() ? mainWindow : petWindow;
        const result = await dialog.showOpenDialog(ownerWindow, {
          title: '选择任务和历史数据保存文件夹',
          defaultPath: currentRoot,
          buttonLabel: '使用此文件夹',
          properties: ['openDirectory', 'createDirectory'],
        });
        if (result.canceled || !result.filePaths[0]) {
          log.info('data', 'Data folder selection cancelled');
          return;
        }

        try {
          const change = dataStore.setDataRoot(result.filePaths[0]);
          if (change.changed) moveFiguresToRoot(change.dataRoot);
          if (change.changed && mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('data:root-changed', {
              dataRoot: change.dataRoot,
            });
          }
          log.info('data', 'Data folder selection completed', change);
        } catch (error) {
          log.error('data', 'Data folder selection failed', error);
          dialog.showErrorBox('无法使用这个文件夹', error.message || String(error));
        }
      },
    },
    {
      label: isAutoLaunchSupported() ? '开机自动启动' : '开机自动启动（仅打包版）',
      type: 'checkbox',
      enabled: isAutoLaunchSupported(),
      checked: isAutoLaunchEnabled(),
      click: (item) => setAutoLaunch(item.checked),
    },
    { type: 'separator' },
    {
      label: `🙈 隐藏${noun}（Ctrl+Alt+P 或再次打开程序可找回）`,
      click: () => setPetHidden(true),
    },
    {
      label: '退出',
      click: () => {
        log.info('app', 'Quit requested from pet context menu');
        app.isQuitting = true;
        app.quit();
      },
    },
  ];
  petMenuOpen = true;
  Menu.buildFromTemplate(template).popup({
    window: petWindow ?? undefined,
    callback: () => {
      petMenuOpen = false;
    },
  });
}

ipcMain.on('desk:open', (_event, route) => {
  if (typeof route === 'string' && /^\/(tasks|calendar)(\?|$)/.test(route)) openPage(route);
});
ipcMain.on('desk:menu', () => deskCalendar.showMenu());
ipcMain.handle('desk:get-expanded', () => deskCalendar.isOpen());
ipcMain.handle('desk:set-expanded', (_event, expanded) => deskCalendar.setExpanded(!!expanded));
const weather = createWeather({
  fetch: (url, init) => net.fetch(url, init),
  getSettings: readSettings,
  writeSettings,
});
ipcMain.handle('desk:weather', () => weather.read());
ipcMain.handle('desk:set-weather', (_event, choice) => weather.set(String(choice || '')));
ipcMain.on('pet:drag', (_event, active) => roam.setDragging(!!active));
ipcMain.on('pet:cat-size', (_event, px) => roam.setCatSize(Number(px)));
ipcMain.on('main:toggle', toggleMainWindow);
ipcMain.on('main:show', showMainWindow);
ipcMain.on('main:hide', () => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide();
});
ipcMain.on('main:is-visible', (event) => {
  event.returnValue = !!(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible());
});

// 主进程弹框代替渲染进程的 window.confirm/alert（后者关闭后输入框常常无法再获得焦点）。
function showDialogFor(event, options) {
  const win = BrowserWindow.fromWebContents(event.sender);
  const response = win
    ? dialog.showMessageBoxSync(win, { title: '时间管理小精灵', ...options })
    : dialog.showMessageBoxSync({ title: '时间管理小精灵', ...options });
  if (win && !win.isDestroyed()) {
    win.focus();
    win.webContents.focus();
  }
  return response;
}

ipcMain.on('dialog:confirm', (event, message) => {
  const response = showDialogFor(event, {
    type: 'question',
    message,
    buttons: ['确定', '取消'],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  });
  event.returnValue = response === 0;
});

ipcMain.on('dialog:alert', (event, message) => {
  showDialogFor(event, { type: 'info', message, buttons: ['确定'], noLink: true });
  event.returnValue = null;
});
ipcMain.on('pet:contextmenu', showPetMenu);
ipcMain.on('pet:scale', (_event, scale) => {
  const v = Number(scale);
  if (v >= 0.2 && v <= 2) petScale = v;
});
ipcMain.on('pet:legacy-theme', (_event, themeId) => finishLegacyInventory(String(themeId || '').slice(0, 80)));

// ---------- 角色包 ----------
function figureCall(action, fn) {
  try {
    return { ok: true, result: fn() };
  } catch (error) {
    log.error('figures', `Figure ${action} failed`, error);
    return { ok: false, error: error.message || String(error) };
  }
}

ipcMain.handle('figures:list', () => figures.list());
ipcMain.handle('figures:selected', () => figures.resolveId(readSettings().figureId));
ipcMain.handle('figures:create', (_event, input) =>
  figureCall('create', () => figures.create(input && typeof input === 'object' ? input : {})),
);
ipcMain.handle('figures:update', (_event, id, patch) => figureCall('update', () => figures.update(id, patch)));
ipcMain.handle('figures:set-action-file', (_event, id, actionId, side, data, ext) =>
  figureCall('set-action-file', () => figures.setActionFile(id, actionId, side, data, ext)),
);
ipcMain.handle('figures:clear-action-file', (_event, id, actionId, side) =>
  figureCall('clear-action-file', () => figures.clearActionFile(id, actionId, side)),
);
ipcMain.handle('figures:set-food-icon', (_event, id, foodId, data, ext) =>
  figureCall('set-food-icon', () => figures.setFoodIcon(id, foodId, data, ext)),
);
ipcMain.handle('figures:remove', (_event, id) =>
  figureCall('remove', () => {
    figures.remove(id);
    return true;
  }),
);
ipcMain.handle('figures:import', (event) => importFigureZip(dialogOwner(event)));
ipcMain.handle('figures:export', (event, id) => exportFigureZip(id, dialogOwner(event)));
ipcMain.handle('figures:inventory', () => {
  const info = activeFigure();
  return info ? figureFood.snapshot(info.figure) : { figureId: '', foods: [] };
});
ipcMain.on('figures:select', (_event, id) => selectFigure(id));
ipcMain.on('figures:preview', (_event, actionOrSlot) => previewFigure(String(actionOrSlot || '')));
ipcMain.on('figures:open-folder', (_event, id) => openFiguresFolder(typeof id === 'string' && id ? id : undefined));

// 主窗口上报奖励时机；key 用来防止重复发放（全局只发一次，只发给当前角色）。
ipcMain.on('food:award', (_event, trigger, key) => {
  if (!TRIGGERS.includes(trigger) || typeof key !== 'string' || !key || key.length > 200) {
    log.warn('figure-food', 'Invalid award ignored', { trigger, key: String(key).slice(0, 80) });
    return;
  }
  const info = activeFigure();
  if (!info) return;
  const { granted, inventory } = figureFood.award(trigger, key, info.figure);
  if (granted.length > 0) {
    roam.hold(4500);
    sendPetState({ type: 'reward', granted, inventory });
  }
});

// 开始番茄钟：小猫先跑到屏幕右下角（上班），到了才切到工作模式，并告诉主窗口开始倒计时
// （主窗口在那之前处于「热身」状态，倒计时不走）。
let petAtWork = false;
let petFocusTitle = '';
let workFallbackTimer = null;

function enterWorkMode() {
  clearTimeout(workFallbackTimer);
  if (!petFocusActive || petAtWork) return;
  petAtWork = true;
  roam.cancelCommute();
  roam.setFocus(true);
  focusPill.setFocus(true, petFocusTitle);
  sendPetState({ type: 'focus', active: true, title: petFocusTitle });
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('pet:at-work');
  log.info('timer', 'Pet arrived at work, focus mode on');
}

ipcMain.on('pet:focus', (_event, active, title) => {
  log.info('timer', 'Focus state received', { active: !!active, title: title || '' });
  const wasActive = petFocusActive;
  petFocusActive = !!active;
  petFocusTitle = title || '';
  if (!active) {
    clearTimeout(workFallbackTimer);
    petAtWork = false;
    roam.setFocus(false);
    focusPill.setFocus(false, '');
    sendPetState({ type: 'focus', active: false, title: '' });
    return;
  }
  if (petAtWork) {
    // 已经在工作：只是任务标题变了
    focusPill.setFocus(true, petFocusTitle);
    sendPetState({ type: 'focus', active: true, title: petFocusTitle });
    return;
  }
  if (!wasActive) {
    // 跑过去最多几秒；万一出了意外也别让番茄钟一直等着
    workFallbackTimer = setTimeout(enterWorkMode, 8000);
    roam.goToWork(enterWorkMode);
  }
});
ipcMain.on('pet:activity', (_event, paused, onBreak) => {
  log.info('timer', 'Activity received', { paused: !!paused, onBreak: !!onBreak });
  focusPill.setPaused(!!paused);
  sendPetState({ type: 'activity', paused: !!paused, onBreak: !!onBreak });
});
// 小猫窗口跟着主题大小缩放：保持底部中点不动，并留在屏幕工作区内。
ipcMain.on('pet:resize', (_event, width, height) => {
  if (!petWindow || petWindow.isDestroyed()) return;
  const w = Math.round(Math.min(600, Math.max(120, Number(width) || 240)));
  const h = Math.round(Math.min(600, Math.max(120, Number(height) || 240)));
  const old = petWindow.getBounds();
  if (old.width === w && old.height === h) return;
  const area = screen.getDisplayMatching(old).workArea;
  const x = Math.min(
    Math.max(area.x, Math.round(old.x + (old.width - w) / 2)),
    area.x + area.width - w,
  );
  const y = Math.min(Math.max(area.y, old.y + old.height - h), area.y + area.height - h);
  // resizable:false 时部分平台会忽略 setBounds 的尺寸，临时放开再关上。
  petWindow.setResizable(true);
  petWindow.setBounds({ x, y, width: w, height: h });
  petWindow.setResizable(false);
  log.info('pet-window', 'Resized for theme', { width: w, height: h });
});
ipcMain.on('pet:celebrate', () => {
  log.info('timer', 'Completion celebration received');
  roam.hold(6500);
  sendPetState({ type: 'celebrate' });
});
ipcMain.on('log:renderer-error', (event, details) => {
  const source = event.sender === petWindow?.webContents ? 'pet-window' : 'main-window';
  log.error(`${source}:renderer`, 'Unhandled renderer error', details);
});
ipcMain.handle('data:load', () => dataStore.loadAll());
ipcMain.handle('data:save-tasks', (_event, tasks) => dataStore.saveTasks(tasks));
ipcMain.handle('data:save-history', (_event, history) => dataStore.saveHistory(history));
ipcMain.handle('data:save-settings', (_event, settings) => dataStore.saveSettings(settings));
ipcMain.handle('data:get-root', () => dataStore.getDataRoot());
ipcMain.handle('ai:get-config', () => ai.getPublicConfig());
ipcMain.handle('ai:set-config', (_event, config) => {
  try {
    return { ok: true, config: ai.setConfig(config) };
  } catch (error) {
    log.error('ai', 'Could not save AI config', error);
    return { ok: false, error: error.message || String(error) };
  }
});
ipcMain.handle('ai:complete', (_event, request) =>
  ai.complete({
    system: String((request && request.system) || ''),
    user: String((request && request.user) || ''),
    jsonSchema: request && request.jsonSchema ? request.jsonSchema : undefined,
  }),
);
// 订阅日历（Outlook / Google / iCloud 的 ICS 链接）。只允许 http(s)/webcal，限制大小和超时。
const MAX_ICS_BYTES = 20 * 1024 * 1024;
ipcMain.handle('calendar:fetch-ics', async (_event, rawUrl) => {
  try {
    const url = new URL(String(rawUrl || '').trim().replace(/^webcals?:\/\//i, 'https://'));
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      return { ok: false, error: '只支持 https:// 或 webcal:// 开头的日历地址。' };
    }
    const response = await net.fetch(url.toString(), {
      headers: { Accept: 'text/calendar, text/plain;q=0.9, */*;q=0.5' },
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) {
      const hint =
        response.status === 401 || response.status === 403 || response.status === 404
          ? '（链接可能已失效或不是公开/私密 iCal 地址）'
          : '';
      return { ok: false, error: `下载失败：HTTP ${response.status}${hint}` };
    }
    const declared = Number(response.headers.get('content-length') || 0);
    if (declared > MAX_ICS_BYTES) return { ok: false, error: '日历文件太大（超过 20 MB）。' };
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > MAX_ICS_BYTES) return { ok: false, error: '日历文件太大（超过 20 MB）。' };
    const text = buffer.toString('utf8');
    if (!/BEGIN:VCALENDAR/i.test(text)) {
      return { ok: false, error: '这个链接返回的不是日历（.ics）数据，请确认复制的是 iCal 格式的地址。' };
    }
    log.info('calendar', 'Fetched subscription', { host: url.host, bytes: buffer.length });
    return { ok: true, text };
  } catch (error) {
    const message = error && error.name === 'TimeoutError' ? '连接超时' : (error && error.message) || String(error);
    log.warn('calendar', 'Subscription fetch failed', { error: message });
    return { ok: false, error: `下载失败：${message}` };
  }
});
// vtime 清单：读本机经典版 Outlook 的日历（只读）。
ipcMain.handle('outlook:events', (_event, startKey, endKey) => outlook.readEvents(startKey, endKey));
ipcMain.on('app:quit', () => {
  log.info('app', 'Quit requested through IPC');
  app.isQuitting = true;
  app.quit();
});

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine, workingDirectory) => {
    log.warn('app', 'Second instance launch blocked', {
      commandLine,
      workingDirectory,
    });
    // 再次打开程序 = 找回被隐藏的小猫。
    if (petHiddenByUser) setPetHidden(false);
    deskCalendar.raise();
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    } else if (petWindow && !petWindow.isDestroyed()) {
      petWindow.show();
      petWindow.focus();
    }
  });

  app.whenReady().then(() => {
    log.init(app);
    if (USER_DATA_OVERRIDE) {
      log.info('app', 'userData overridden by ELF_USER_DATA_DIR', { userData: USER_DATA_OVERRIDE });
    }
    settingsFile = path.join(app.getPath('userData'), 'app-settings.json');
    const dataRoot = dataStore.init(app);
    ai.init(app);
    initFigures(dataRoot);
    toy.init({
      dir: path.join(app.getPath('userData'), 'tease-toy'),
      getSettings: readSettings,
      writeSettings,
    });
    focusPill.init({
      loadPage: (win) => loadRoute(win, 'focus-pill.html'),
      getSettings: readSettings,
      writeSettings,
      anchor: () => {
        if (!petWindow || petWindow.isDestroyed()) return null;
        const b = petWindow.getBounds();
        return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) };
      },
    });
    log.info('app', 'Electron app ready with single-instance lock', {
      autostart: process.argv.includes('--autostart'),
    });
    initAutoLaunch();
    createMainWindow();
    createPetWindow();
    createTray();
    deskCalendar.init({
      loadPage: (win) => loadRoute(win, 'desk-calendar.html'),
      monitor: (win) => monitorWindow(win, 'desk-calendar', 'desk-calendar.html'),
      getSettings: readSettings,
      writeSettings,
      openPage,
    });
    initDailyPlanTriggers();
    if (!globalShortcut.register('CommandOrControl+Alt+T', toggleTease)) {
      log.warn('tease', 'Could not register the Ctrl+Alt+T shortcut');
    }
    if (!globalShortcut.register('CommandOrControl+Alt+P', () => setPetHidden(!petHiddenByUser))) {
      log.warn('pet', 'Could not register the Ctrl+Alt+P shortcut');
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
        createPetWindow();
      }
    });
  });
}

process.on('uncaughtException', (error) => {
  log.error('process', 'Uncaught exception', error);
});
process.on('unhandledRejection', (reason) => {
  log.error('process', 'Unhandled promise rejection', reason);
});
app.on('before-quit', () => {
  // 任何途径的退出（菜单、托盘、macOS Cmd+Q、系统关机）都不再被“关闭即隐藏”拦住。
  app.isQuitting = true;
  roam.shutdown();
  focusPill.destroy();
  figures.close();
  clearTimeout(legacyInventoryTimer);
  log.info('app', 'before-quit');
});
app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  log.info('app', 'will-quit');
});

// The pet is a persistent desktop resident, so don't auto-quit when the main
// window is hidden/closed. Quit is triggered explicitly from the pet menu.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    // Windows are never all closed in normal use (pet stays), but guard anyway.
    if (app.isQuitting) app.quit();
  }
});
