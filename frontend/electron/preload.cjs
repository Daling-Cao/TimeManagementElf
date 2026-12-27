const { contextBridge, ipcRenderer } = require('electron');

function errorDetails(kind, value) {
  if (value instanceof Error) {
    return { kind, name: value.name, message: value.message, stack: value.stack };
  }
  return { kind, message: String(value) };
}

window.addEventListener('error', (event) => {
  ipcRenderer.send('log:renderer-error', {
    kind: 'window.error',
    message: event.message,
    filename: event.filename,
    line: event.lineno,
    column: event.colno,
    stack: event.error?.stack,
  });
});

window.addEventListener('unhandledrejection', (event) => {
  ipcRenderer.send('log:renderer-error', errorDetails('unhandledrejection', event.reason));
});

// Minimal, safe bridge for both the desktop pet renderer and the main window.
contextBridge.exposeInMainWorld('petAPI', {
  toggleMain: () => ipcRenderer.send('main:toggle'),
  contextMenu: () => ipcRenderer.send('pet:contextmenu'),
  quit: () => ipcRenderer.send('app:quit'),
  // Main window -> pet state signals.
  setFocus: (active, title) => ipcRenderer.send('pet:focus', !!active, title || ''),
  celebrate: () => ipcRenderer.send('pet:celebrate'),
  setActivity: (paused, onBreak) => ipcRenderer.send('pet:activity', !!paused, !!onBreak),
  resize: (width, height) => ipcRenderer.send('pet:resize', width, height),
  // Pet window: 拖拽开始/结束（拖拽时自由活动引擎让位，松手后吸附到最近的表面）。
  dragging: (active) => ipcRenderer.send('pet:drag', !!active),
  // Pet window: 小猫当前显示大小（px），引擎据此把小猫脚底贴到边缘上。
  setCatSize: (px) => ipcRenderer.send('pet:cat-size', px),
  // 奖励：main window 上报时机（pomodoro / task / sprint）；key 保证同一件事只奖励一次。
  award: (trigger, key) => ipcRenderer.send('food:award', String(trigger), String(key)),
  // 当前角色的食物库存
  getFood: () => ipcRenderer.invoke('figures:inventory'),
  // Pet window：启动时上报一次旧的 localStorage['pet-theme']（迁移旧库存 / 选中角色）。
  reportLegacyTheme: (themeId) => ipcRenderer.send('pet:legacy-theme', String(themeId || '')),
  // Pet window：整体缩放，供管理窗口「角色」页显示当前大小。
  reportScale: (scale) => ipcRenderer.send('pet:scale', Number(scale)),
  // Pet window subscribes to state messages forwarded by the main process.
  onState: (cb) => {
    const listener = (_event, data) => cb(data);
    ipcRenderer.on('pet:state', listener);
    return () => ipcRenderer.removeListener('pet:state', listener);
  },
});

// 逗猫玩具窗口：主进程把当前玩具（内置/自定义）发过来。
contextBridge.exposeInMainWorld('toyAPI', {
  onConfig: (cb) => {
    const listener = (_event, config) => cb(config || {});
    ipcRenderer.on('toy:config', listener);
    return () => ipcRenderer.removeListener('toy:config', listener);
  },
});

// 角色包：主窗口里的设置页和宠物窗口都会用到。
contextBridge.exposeInMainWorld('figuresAPI', {
  list: () => ipcRenderer.invoke('figures:list'),
  getSelected: () => ipcRenderer.invoke('figures:selected'),
  select: (id) => ipcRenderer.send('figures:select', String(id || '')),
  create: (input) => ipcRenderer.invoke('figures:create', input),
  update: (id, patch) => ipcRenderer.invoke('figures:update', id, patch),
  // data: Uint8Array（页面里读取的文件内容），ext: gif / png / webp / jpg
  setActionFile: (id, actionId, side, data, ext) =>
    ipcRenderer.invoke('figures:set-action-file', id, actionId, side, data, ext),
  clearActionFile: (id, actionId, side) => ipcRenderer.invoke('figures:clear-action-file', id, actionId, side),
  setFoodIcon: (id, foodId, data, ext) => ipcRenderer.invoke('figures:set-food-icon', id, foodId, data, ext),
  remove: (id) => ipcRenderer.invoke('figures:remove', id),
  importZip: () => ipcRenderer.invoke('figures:import'),
  exportZip: (id) => ipcRenderer.invoke('figures:export', id),
  openFolder: (id) => ipcRenderer.send('figures:open-folder', id),
  preview: (actionOrSlot) => ipcRenderer.send('figures:preview', String(actionOrSlot || '')),
  // 桌面上的整体缩放
  getScale: () => ipcRenderer.invoke('figures:get-scale'),
  setScale: (scale) => ipcRenderer.send('figures:set-scale', Number(scale)),
  getInventory: () => ipcRenderer.invoke('figures:inventory'),
  onChanged: (cb) => {
    const listener = () => cb();
    ipcRenderer.on('figures:changed', listener);
    return () => ipcRenderer.removeListener('figures:changed', listener);
  },
  onSelectedChanged: (cb) => {
    const listener = (_event, id) => cb(String(id || ''));
    ipcRenderer.on('figures:selected-changed', listener);
    return () => ipcRenderer.removeListener('figures:selected-changed', listener);
  },
});

// 替代 window.confirm / alert：Windows 上 Electron 原生弹窗关闭后，页面输入框经常拿不到焦点，
// 表现为总结、新建任务等输入框"有时打不了字"。改由主进程弹框并在关闭后把焦点还给页面。
// 用同步 IPC，调用方可以像 confirm() 一样直接拿到布尔值。
contextBridge.exposeInMainWorld('dialogAPI', {
  confirm: (message) => ipcRenderer.sendSync('dialog:confirm', String(message)),
  alert: (message) => ipcRenderer.sendSync('dialog:alert', String(message)),
});

// 主窗口：显示自己，以及接收“每日规划”的检查/打开请求。
contextBridge.exposeInMainWorld('appAPI', {
  showMain: () => ipcRenderer.send('main:show'),
  hideMain: () => ipcRenderer.send('main:hide'),
  isMainVisible: () => ipcRenderer.sendSync('main:is-visible'),
  onNavigate: (cb) => {
    const listener = (_event, route) => cb(String(route || '/tasks'));
    ipcRenderer.on('app:navigate', listener);
    return () => ipcRenderer.removeListener('app:navigate', listener);
  },
  onPlanCheck: (cb) => {
    const listener = (_event, payload) => cb(payload || {});
    ipcRenderer.on('plan:check', listener);
    return () => ipcRenderer.removeListener('plan:check', listener);
  },
  onSearchOpen: (cb) => {
    const listener = () => cb();
    ipcRenderer.on('search:open', listener);
    return () => ipcRenderer.removeListener('search:open', listener);
  },
  // 小猫跑到屏幕右下角了：番茄钟从这时开始倒计时
  onPetAtWork: (cb) => {
    const listener = () => cb();
    ipcRenderer.on('pet:at-work', listener);
    return () => ipcRenderer.removeListener('pet:at-work', listener);
  },
  onPlanOpen: (cb) => {
    const listener = () => cb();
    ipcRenderer.on('plan:open', listener);
    return () => ipcRenderer.removeListener('plan:open', listener);
  },
});

// AI 助手：配置保存在主进程（key 加密），请求也由主进程发出，页面拿不到 key。
contextBridge.exposeInMainWorld('aiAPI', {
  getConfig: () => ipcRenderer.invoke('ai:get-config'),
  setConfig: (config) => ipcRenderer.invoke('ai:set-config', config),
  complete: (request) => ipcRenderer.invoke('ai:complete', request),
});

// 订阅日历：由主进程下载 ICS（页面直接请求会被跨域拦截）。
contextBridge.exposeInMainWorld('calendarAPI', {
  fetchIcs: (url) => ipcRenderer.invoke('calendar:fetch-ics', url),
});

// vtime 清单：主进程通过 Outlook COM 读取本机日历。
contextBridge.exposeInMainWorld('outlookAPI', {
  getEvents: (startKey, endKey) => ipcRenderer.invoke('outlook:events', startKey, endKey),
});

// 桌面台历窗口。
contextBridge.exposeInMainWorld('deskAPI', {
  open: (route) => ipcRenderer.send('desk:open', String(route || '')),
  menu: () => ipcRenderer.send('desk:menu'),
  getExpanded: () => ipcRenderer.invoke('desk:get-expanded'),
  setExpanded: (expanded) => ipcRenderer.invoke('desk:set-expanded', !!expanded),
  weather: () => ipcRenderer.invoke('desk:weather'),
  setWeather: (choice) => ipcRenderer.invoke('desk:set-weather', String(choice || '')),
  onEditWeather: (cb) => {
    const listener = () => cb();
    ipcRenderer.on('desk:edit-weather', listener);
    return () => ipcRenderer.removeListener('desk:edit-weather', listener);
  },
});

contextBridge.exposeInMainWorld('dataAPI', {
  load: () => ipcRenderer.invoke('data:load'),
  saveTasks: (tasks) => ipcRenderer.invoke('data:save-tasks', tasks),
  saveHistory: (history) => ipcRenderer.invoke('data:save-history', history),
  saveSettings: (settings) => ipcRenderer.invoke('data:save-settings', settings),
  getRoot: () => ipcRenderer.invoke('data:get-root'),
  onRootChanged: (cb) => {
    const listener = (_event, payload) => cb(payload);
    ipcRenderer.on('data:root-changed', listener);
    return () => ipcRenderer.removeListener('data:root-changed', listener);
  },
});
