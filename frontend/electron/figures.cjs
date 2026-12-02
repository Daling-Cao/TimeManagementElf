'use strict';
// 角色（figure）仓库：内置角色 + 数据文件夹里的用户角色，收件文件夹，外部修改监听。
//
//   内置：<builtinDir>/<id>/figure.json（只读，页面用相对路径 ./figures/<id>/ 读取）
//   用户：<root>/figures/<id>/（figure.json + 图片；在应用里改过的带 .local-edits 标记）
//   收件：<root>/figures/inbox/*.zip（安装成功删除，失败改名 .zip.failed）
//   备份：<root>/figures/.backup/<id>/
//
// 页面通过 elf-figure://figures/<id>/<file> 读取用户角色的文件。
// 不在顶层 require('electron')：protocol / net 由 init 传入，测试可以直接在 Node 里跑。

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const log = require('./logger.cjs');
const { SCHEMA_VERSION, IMAGE_EXTS, MAX_ZIP_BYTES, cleanFigure, cleanText, isImageFileName } = require('./figure-schema.cjs');
const { readPackage, writeFigureDir, exportFigure, isImage, targetId, MAX_FILE_BYTES } = require('./figure-package.cjs');

const SCHEME = 'elf-figure';
const FALLBACK_ID = 'cat';
const FIGURE_ID_RE = /^[a-z0-9-]{3,40}$/;
const ACTION_ID_RE = /^[A-Za-z0-9_-]{1,32}$/;
const LOCAL_EDITS = '.local-edits';
const MINE_SUFFIX = '（我的修改）';
const READ_ONLY_MSG = '内置角色是只读的，请先复制一份';
const INBOX_DEBOUNCE_MS = 500;
const RELOAD_DEBOUNCE_MS = 300;

let builtinDir = '';
let figuresDir = '';
let inboxDir = '';
let onChange = () => {};
let watchEnabled = true;
/** @type {Map<string, object>} */
let builtins = new Map();
/** @type {Map<string, object>} */
let users = new Map();
let watcher = null;
let inboxTimer = null;
const reloadTimers = new Map();
let inboxChain = Promise.resolve();

function emit(evt) {
  try {
    onChange(evt);
  } catch (error) {
    log.error('figures', 'onChange handler failed', { error });
  }
}

/** 必须在 app ready 之前调用。 */
function registerScheme(protocol) {
  protocol.registerSchemesAsPrivileged([
    { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
  ]);
}

function handleRequest(request, net) {
  try {
    const url = new URL(request.url);
    // 页面用 encodeURIComponent 拼文件名（可能有空格），这里按段解码
    let parts;
    try {
      parts = url.pathname.replace(/^\/+/, '').split('/').map(decodeURIComponent);
    } catch {
      return new Response('Not found', { status: 404 });
    }
    const [id, file] = parts;
    if (url.hostname !== 'figures' || parts.length !== 2 || !users.has(id) || !isImageFileName(file)) {
      return new Response('Not found', { status: 404 });
    }
    const filePath = path.join(figuresDir, id, file);
    if (!fs.existsSync(filePath)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(filePath).toString());
  } catch (error) {
    log.error('figures', 'Protocol request failed', { url: request.url, error });
    return new Response('Error', { status: 500 });
  }
}

/**
 * @param {{ builtinDir: string, root: string, protocol?: any, net?: any,
 *   onChange?: (evt: { type: 'changed'|'installed'|'error', id?: string, message?: string }) => void,
 *   watch?: boolean }} opts  watch=false 关闭监听和启动时的收件扫描（测试用）
 */
function init(opts) {
  close();
  builtinDir = opts.builtinDir;
  onChange = typeof opts.onChange === 'function' ? opts.onChange : () => {};
  watchEnabled = opts.watch !== false;
  builtins = loadBuiltins();
  if (opts.protocol && opts.net) opts.protocol.handle(SCHEME, (request) => handleRequest(request, opts.net));
  setRoot(opts.root);
}

/** 数据文件夹更换后调用：重新指向、重新加载、重启监听。 */
function setRoot(root) {
  stopWatching();
  figuresDir = path.join(root, 'figures');
  inboxDir = path.join(figuresDir, 'inbox');
  fs.mkdirSync(inboxDir, { recursive: true });
  users = loadUsers();
  if (watchEnabled) {
    startWatching();
    processInbox().catch((error) => log.error('figures', 'Inbox scan failed', { error }));
  }
  log.info('figures', 'Figure store ready', { root: figuresDir, builtins: [...builtins.keys()], users: [...users.keys()] });
}

// ---------- 读取 ----------
function presentImages(dir) {
  return new Set(fs.readdirSync(dir).filter(isImageFileName));
}

/** 读取并清洗 <dir>/figure.json；figure.id 以目录名为准。出错时抛出。 */
function loadDir(dir, id) {
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(path.join(dir, 'figure.json'), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('缺少 figure.json');
    throw new Error(`figure.json 不是有效的 JSON：${error.message}`);
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) raw = { ...raw, id };
  return cleanFigure(raw, { files: presentImages(dir) });
}

function loadBuiltins() {
  const out = new Map();
  let names = [];
  try {
    names = fs.readdirSync(builtinDir).sort();
  } catch (error) {
    log.error('figures', 'Built-in figures missing', { builtinDir, error });
  }
  for (const id of names) {
    if (!FIGURE_ID_RE.test(id)) continue;
    try {
      out.set(id, loadDir(path.join(builtinDir, id), id));
    } catch (error) {
      log.error('figures', 'Built-in figure invalid', { id, error });
    }
  }
  return out;
}

function isUserId(id) {
  return typeof id === 'string' && FIGURE_ID_RE.test(id) && id !== 'inbox' && !builtins.has(id);
}

function loadUsers() {
  const out = new Map();
  for (const ent of fs.readdirSync(figuresDir, { withFileTypes: true })) {
    if (!ent.isDirectory() || !isUserId(ent.name)) continue;
    try {
      out.set(ent.name, loadDir(path.join(figuresDir, ent.name), ent.name));
    } catch (error) {
      log.warn('figures', 'Skipping invalid figure', { id: ent.name, error: error.message });
      emit({ type: 'error', id: ent.name, message: `角色 ${ent.name} 加载失败：${error.message}` });
    }
  }
  return out;
}

/** 重新读取一个用户角色（外部修改 figure.json 后）。无效时保留上一份有效配置并报告错误。 */
function reload(id) {
  if (!isUserId(id)) return;
  const dir = path.join(figuresDir, id);
  if (!fs.existsSync(path.join(dir, 'figure.json')) && !fs.existsSync(dir)) {
    if (users.delete(id)) emit({ type: 'changed', id });
    return;
  }
  try {
    const figure = loadDir(dir, id);
    if (JSON.stringify(figure) === JSON.stringify(users.get(id))) return;
    users.set(id, figure);
    emit({ type: 'changed', id });
  } catch (error) {
    log.warn('figures', 'Figure reload failed, keeping last valid config', { id, error: error.message });
    emit({ type: 'error', id, message: `角色 ${id} 的配置有错误，继续使用上一份有效配置：${error.message}` });
  }
}

// ---------- 查询 ----------
function info(id) {
  const builtin = builtins.has(id);
  const figure = builtin ? builtins.get(id) : users.get(id);
  if (!figure) return null;
  return {
    id,
    name: figure.name,
    version: figure.version,
    builtin,
    figure,
    baseUrl: builtin ? `./figures/${id}/` : `${SCHEME}://figures/${id}/`,
  };
}

function list() {
  const byName = (a, b) => a.localeCompare(b);
  return [...[...builtins.keys()].sort(byName), ...[...users.keys()].sort(byName)].map(info);
}

function get(id) {
  return typeof id === 'string' ? info(id) : null;
}

function resolveId(id) {
  return get(id) ? id : FALLBACK_ID;
}

function folder(id) {
  if (id === undefined) return figuresDir;
  if (builtins.has(id)) return path.join(builtinDir, id);
  if (users.has(id)) return path.join(figuresDir, id);
  throw new Error(`找不到角色：${id}`);
}

// ---------- 修改 ----------
function editable(id) {
  if (builtins.has(id)) throw new Error(READ_ONLY_MSG);
  const figure = users.get(id);
  if (!figure) throw new Error(`找不到角色：${id}`);
  return figure;
}

function usedFiles(figure) {
  const used = new Set();
  for (const a of Object.values(figure.actions)) for (const f of Object.values(a.files)) used.add(f);
  for (const food of figure.foods) if (food.icon) used.add(food.icon);
  return used;
}

/** 清洗后写入 figure.json（先写临时文件再替换）并打上 .local-edits 标记 */
function save(id, raw) {
  const dir = path.join(figuresDir, id);
  const figure = cleanFigure({ ...raw, id, schemaVersion: SCHEMA_VERSION }, { files: presentImages(dir) });
  const file = path.join(dir, 'figure.json');
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(figure, null, 2));
  fs.renameSync(`${file}.tmp`, file);
  fs.writeFileSync(path.join(dir, LOCAL_EDITS), new Date().toISOString());
  users.set(id, figure);
  emit({ type: 'changed', id });
  return info(id);
}

function dropIfUnused(id, file) {
  if (!file || usedFiles(users.get(id)).has(file)) return;
  fs.rmSync(path.join(figuresDir, id, file), { force: true });
}

function normalizeExt(ext) {
  const e = String(ext || '').toLowerCase().replace(/^\./, '');
  return e === 'jpeg' ? 'jpg' : e;
}

function writeImage(id, base, data, ext) {
  const e = normalizeExt(ext);
  const buf = data instanceof Uint8Array ? data : null;
  if (!buf || !IMAGE_EXTS.includes(e) || !isImage(buf, e)) throw new Error('只能使用 GIF / PNG / WebP / JPG 图片');
  if (buf.length > MAX_FILE_BYTES) throw new Error('图片不能超过 20 MB');
  const name = `${base}-${Date.now().toString(36)}.${e}`;
  fs.writeFileSync(path.join(figuresDir, id, name), buf);
  return name;
}

function update(id, patch) {
  const cur = editable(id);
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('无效的修改');
  return save(id, { ...cur, ...patch });
}

function setActionFile(id, actionId, side, data, ext) {
  const cur = editable(id);
  if (!ACTION_ID_RE.test(String(actionId)) || !['l', 'r'].includes(side)) throw new Error('无效的动作');
  const name = writeImage(id, `${actionId}-${side}`, data, ext);
  const action = Object.hasOwn(cur.actions, actionId) ? cur.actions[actionId] : { name: actionId, files: {}, motion: 'none' };
  const old = action.files[side];
  const result = save(id, { ...cur, actions: { ...cur.actions, [actionId]: { ...action, files: { ...action.files, [side]: name } } } });
  dropIfUnused(id, old);
  return result;
}

function clearActionFile(id, actionId, side) {
  const cur = editable(id);
  if (!Object.hasOwn(cur.actions, actionId) || !['l', 'r'].includes(side)) throw new Error('无效的动作');
  const action = cur.actions[actionId];
  const files = { ...action.files };
  const old = files[side];
  delete files[side];
  const result = save(id, { ...cur, actions: { ...cur.actions, [actionId]: { ...action, files } } });
  dropIfUnused(id, old);
  return result;
}

function setFoodIcon(id, foodId, data, ext) {
  const cur = editable(id);
  const food = cur.foods.find((f) => f.id === foodId);
  if (!food) throw new Error(`找不到食物：${foodId}`);
  const name = writeImage(id, `food-${foodId}`, data, ext);
  // 内置的猫条 / 猫粮图优先于图标：图标保存成功的同一次写入里去掉它（上传失败时保持原样）
  const withIcon = (f) => {
    const { builtinArt: _drop, ...rest } = f;
    return { ...rest, icon: name };
  };
  const result = save(id, { ...cur, foods: cur.foods.map((f) => (f.id === foodId ? withIcon(f) : f)) });
  dropIfUnused(id, food.icon);
  return result;
}

/** 删除用户角色：目录移到 .backup/<id>（每个 id 只保留最近一份） */
function remove(id) {
  editable(id);
  const backupRoot = path.join(figuresDir, '.backup');
  fs.mkdirSync(backupRoot, { recursive: true });
  const backup = path.join(backupRoot, id);
  fs.rmSync(backup, { recursive: true, force: true });
  fs.renameSync(path.join(figuresDir, id), backup);
  users.delete(id);
  emit({ type: 'changed', id });
}

function referencedFiles(id) {
  const dir = folder(id);
  const files = new Map();
  for (const name of usedFiles(get(id).figure)) files.set(name, new Uint8Array(fs.readFileSync(path.join(dir, name))));
  return files;
}

/** 把一个角色写成新的用户角色并载入 */
function writeCopy(figure, files) {
  const { id } = writeFigureDir(figuresDir, { figure, files }, { reservedIds: [...builtins.keys()] });
  users.set(id, loadDir(path.join(figuresDir, id), id));
  return id;
}

function create({ copyFrom, name } = {}) {
  const src = get(copyFrom);
  if (!src) throw new Error(`找不到角色：${copyFrom}`);
  let id = `my-${Date.now().toString(36)}`;
  while (get(id) || fs.existsSync(path.join(figuresDir, id))) id = `my-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const figure = cleanFigure({ ...src.figure, id, name: cleanText(name, src.name, 40), version: '1.0.0' });
  const newId = writeCopy(figure, referencedFiles(copyFrom));
  emit({ type: 'changed', id: newId });
  return info(newId);
}

/** 未被占用的 <id>-mine、<id>-mine-2…（不超过 40 个字符），已有的修改副本永远不会被覆盖 */
function freeMineId(id) {
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? '-mine' : `-mine-${n}`;
    const candidate = `${id.slice(0, 40 - suffix.length)}${suffix}`;
    if (isUserId(candidate) && !users.has(candidate) && !fs.existsSync(path.join(figuresDir, candidate))) return candidate;
  }
}

/** 安装前把带本地修改的旧版本另存为 <id>-mine（已存在时用 <id>-mine-2…） */
function keepLocalEdits(id) {
  const cur = users.get(id);
  if (!cur || !fs.existsSync(path.join(figuresDir, id, LOCAL_EDITS))) return;
  const mineId = freeMineId(id);
  const name = `${cur.name.slice(0, 40 - MINE_SUFFIX.length)}${MINE_SUFFIX}`;
  const savedId = writeCopy(cleanFigure({ ...cur, id: mineId, name }), referencedFiles(id));
  fs.writeFileSync(path.join(figuresDir, savedId, LOCAL_EDITS), new Date().toISOString());
  log.info('figures', 'Kept local edits as a copy', { id, copy: savedId });
}

function parseVersion(v) {
  const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?/.exec(String(v || '').trim());
  if (!m) return { nums: [0, 0, 0], pre: '' };
  return { nums: [Number(m[1]), Number(m[2] || 0), Number(m[3] || 0)], pre: m[4] || '' };
}

/** semver 比较：a > b 返回正数 */
function compareVersions(a, b) {
  const x = parseVersion(a);
  const y = parseVersion(b);
  for (let i = 0; i < 3; i++) if (x.nums[i] !== y.nums[i]) return x.nums[i] - y.nums[i];
  if (x.pre === y.pre) return 0;
  if (!x.pre) return 1;
  if (!y.pre) return -1;
  return x.pre < y.pre ? -1 : 1;
}

/**
 * 统一安装入口（导入、收件文件夹、以后的同步）。
 * @param {Uint8Array} buf
 * @param {{ onlyIfNewer?: boolean }} [opts]  onlyIfNewer：已安装且版本不更低时跳过，返回 null
 */
function installZip(buf, opts = {}) {
  const pkg = readPackage(buf);
  const reservedIds = [...builtins.keys()];
  const id = targetId(pkg.figure.id, reservedIds);
  const cur = users.get(id);
  if (opts.onlyIfNewer && cur && compareVersions(pkg.figure.version, cur.version) <= 0) return null;
  keepLocalEdits(id);
  writeFigureDir(figuresDir, pkg, { reservedIds });
  users.set(id, loadDir(path.join(figuresDir, id), id));
  log.info('figures', 'Figure installed', { id, version: pkg.figure.version });
  emit({ type: 'installed', id });
  return info(id);
}

function exportZip(id) {
  if (!get(id)) throw new Error(`找不到角色：${id}`);
  return exportFigure(folder(id));
}

// ---------- 收件文件夹 ----------
async function scanInbox() {
  let names;
  try {
    names = await fs.promises.readdir(inboxDir);
  } catch {
    return;
  }
  for (const name of names.filter((n) => n.toLowerCase().endsWith('.zip')).sort()) {
    const file = path.join(inboxDir, name);
    let buf;
    try {
      const stat = await fs.promises.stat(file);
      if (stat.size > MAX_ZIP_BYTES) {
        await failInboxFile(file, name, new Error('角色包太大（超过 200 MB）'));
        continue;
      }
      buf = new Uint8Array(await fs.promises.readFile(file));
    } catch (error) {
      // 还在复制中（被占用）或已被拿走：下次再看
      log.warn('figures', 'Inbox file not readable yet', { name, error: error.message });
      continue;
    }
    try {
      installZip(buf);
      await fs.promises.rm(file, { force: true });
    } catch (error) {
      await failInboxFile(file, name, error);
    }
  }
}

/** 安装失败：改名 .zip.failed（不再重试）并提示 */
async function failInboxFile(file, name, error) {
  log.error('figures', 'Inbox install failed', { name, error });
  try {
    await fs.promises.rm(`${file}.failed`, { force: true });
    await fs.promises.rename(file, `${file}.failed`);
  } catch (renameError) {
    log.error('figures', 'Could not mark inbox file as failed', { name, error: renameError });
  }
  emit({ type: 'error', message: `安装 ${name} 失败：${error.message}` });
}

/** 安装收件文件夹里的所有 .zip（串行执行，不会并发处理同一个文件） */
function processInbox() {
  inboxChain = inboxChain.then(scanInbox, scanInbox);
  return inboxChain;
}

// ---------- 监听 ----------
function scheduleInbox() {
  clearTimeout(inboxTimer);
  inboxTimer = setTimeout(() => {
    inboxTimer = null;
    processInbox().catch((error) => log.error('figures', 'Inbox processing failed', { error }));
  }, INBOX_DEBOUNCE_MS);
}

function scheduleReload(id) {
  clearTimeout(reloadTimers.get(id));
  reloadTimers.set(
    id,
    setTimeout(() => {
      reloadTimers.delete(id);
      reload(id);
    }, RELOAD_DEBOUNCE_MS),
  );
}

function onWatchEvent(filename) {
  if (!filename) return;
  const parts = String(filename).split(/[\\/]/);
  if (parts[0] === 'inbox') return scheduleInbox();
  // 用户角色目录本身（新增 / 删除）或它的 figure.json
  if (isUserId(parts[0]) && (parts.length === 1 || (parts.length === 2 && parts[1] === 'figure.json'))) {
    scheduleReload(parts[0]);
  }
}

function startWatching() {
  // 监听整个 figures/（递归）：收件文件夹和每个角色的 figure.json 都在里面。
  // 不直接监听角色目录，Windows 上被监听的目录无法改名（安装时要整体替换）。
  try {
    watcher = fs.watch(figuresDir, { recursive: true }, (_event, filename) => onWatchEvent(filename));
  } catch (error) {
    log.warn('figures', 'Recursive watch unavailable, watching inbox only', { error: error.message });
    try {
      watcher = fs.watch(inboxDir, () => scheduleInbox());
    } catch (inboxError) {
      log.error('figures', 'Could not watch inbox', { error: inboxError });
      return;
    }
  }
  watcher.on('error', (error) => log.error('figures', 'Watcher error', { error }));
}

function stopWatching() {
  if (watcher) watcher.close();
  watcher = null;
  clearTimeout(inboxTimer);
  inboxTimer = null;
  for (const t of reloadTimers.values()) clearTimeout(t);
  reloadTimers.clear();
}

/** 停止监听（退出 / 测试结束时） */
function close() {
  stopWatching();
}

module.exports = {
  registerScheme,
  init,
  setRoot,
  list,
  get,
  resolveId,
  create,
  update,
  setActionFile,
  clearActionFile,
  setFoodIcon,
  remove,
  installZip,
  exportZip,
  processInbox,
  folder,
  reload,
  close,
  compareVersions,
};
