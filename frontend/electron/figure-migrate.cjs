'use strict';
// 旧「自定义主题」(userData/pet-themes/custom-*) → 角色包 (figures/<id>/) 的一次性迁移。
// 旧数据不删除：全部成功后把 oldRoot 重命名为 oldRoot + '.migrated'。
const fs = require('node:fs');
const path = require('node:path');
const { DEFAULT_FIGURE_ID, cleanFigure, SLOT_IDS, MOTIONS } = require('./figure-schema.cjs');
// 旧动作库（pet-actions.json）里动作的显示名，仅迁移时给旧槽位起名用。
const LEGACY_ACTION_NAMES = {
  walk: '走路', run: '奔跑', climb: '爬墙 / 倒挂行走', jumpstart: '起跳', jumpair: '空中', jumpland: '落地',
  sit: '坐下发呆', lick: '舔毛', stretch: '伸懒腰', sleep: '趴着睡觉', teasewatch: '盯着玩具',
  teasecrouch: '准备扑', teasepaw: '坐着拨弄', pouncestart: '扑前蓄力', pounceair: '扑出去',
  pounceland: '扑完落地', eattreat: '吃猫条', eatkibble: '吃猫粮', eatdone: '吃完满足', drag: '被拎起来',
};

const STANDARD = { idle: '闲置', focus: '专注', celebrate: '庆祝', play: '调皮' };
const ACT_RE = /^act-([a-z]{2,16})-([lr])$/;
const FOOD_EAT = { eattreat: 'treat', eatkibble: 'kibble' };

function legacyThemeToFigureId(themeId) {
  const id = String(themeId || '');
  return id.startsWith('custom-') ? id : DEFAULT_FIGURE_ID;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function pickSingle(state, actions) {
  return typeof state === 'string' && state && Object.hasOwn(actions, state) ? [state] : [];
}

/** 旧主题 → 未清洗的 figure 对象 + 需要复制的文件 [{ from, name }]。 */
function convert(theme, cat, themeDir, catDir) {
  const files = theme.files || {};
  const sizes = theme.sizes || {};
  const motions = theme.motions || {};
  const actions = {};
  const copy = [];

  const addFile = (name, from) => {
    if (!copy.some((c) => c.name === name)) copy.push({ from, name });
  };
  const uploaded = (key) => {
    const name = files[key];
    if (typeof name !== 'string') return null;
    return fs.existsSync(path.join(themeDir, name)) ? name : null;
  };
  const motionOf = (key, fallback) => (MOTIONS.includes(motions[key]) ? motions[key] : fallback);

  // 标准状态：没上传的用内置角色在同样情况下的动画（像素画，所以这时要 pixelated）。
  // 保留左 / 右；文件名加前缀，免得和用户上传的同名文件混在一起。
  let usesCatArt = false;
  const builtinAction = {
    idle: cat.behavior.idle[0],
    focus: cat.behavior.focus[0],
    celebrate: cat.behavior.celebrate.actions[0],
    play: 'play',
  };
  for (const [id, label] of Object.entries(STANDARD)) {
    const base = cat.actions[builtinAction[id]];
    const name = uploaded(id);
    const stateFiles = {};
    if (name) {
      stateFiles.l = name;
      addFile(name, path.join(themeDir, name));
    } else if (base) {
      for (const [side, file] of Object.entries(base.files)) {
        stateFiles[side] = `builtin-${file}`;
        addFile(stateFiles[side], path.join(catDir, file));
        usesCatArt = true;
      }
    }
    actions[id] = {
      name: label,
      files: stateFiles,
      motion: motionOf(id, base ? base.motion : 'none'),
    };
    if (sizes[id] !== undefined) actions[id].size = sizes[id];
  }

  // 自定义状态：没上传的显示闲置动画
  for (const s of Array.isArray(theme.customStates) ? theme.customStates : []) {
    if (!s || typeof s.id !== 'string') continue;
    const up = uploaded(s.id);
    if (up) addFile(up, path.join(themeDir, up));
    actions[s.id] = { name: s.name || s.id, files: up ? { l: up } : { ...actions.idle.files }, motion: motionOf(s.id, 'none') };
    if (sizes[s.id] !== undefined) actions[s.id].size = sizes[s.id];
  }

  // 动作库槽位 act-<x>-<l|r> → 动作 <x>（保留左 / 右）
  const actIds = new Set();
  for (const key of Object.keys(files)) {
    const m = ACT_RE.exec(key);
    const name = m && uploaded(key);
    if (!name) continue;
    const [, x, side] = m;
    if (!actions[x]) actions[x] = { name: LEGACY_ACTION_NAMES[x] || x, files: {}, motion: 'none' };
    actIds.add(x);
    actions[x].files[side] = name;
    addFile(name, path.join(themeDir, name));
    if (sizes[key] !== undefined && actions[x].size === undefined) actions[x].size = sizes[key];
    if (actions[x].motion === 'none') actions[x].motion = motionOf(key, 'none');
  }

  // 槽位：同名；舔毛 / 伸懒腰合并进 fidget（两个动作各自保留）
  const slots = {};
  for (const x of actIds) {
    if (x !== 'lick' && x !== 'stretch' && SLOT_IDS.includes(x)) slots[x] = [x];
  }
  const fidget = ['lick', 'stretch'].filter((x) => actIds.has(x));
  if (fidget.length) slots.fidget = fidget;

  // 食物：沿用内置角色；旧的吃东西动作接到对应食物上
  const foods = JSON.parse(JSON.stringify(cat.foods || []));
  for (const [actId, foodId] of Object.entries(FOOD_EAT)) {
    const food = foods.find((f) => f.id === foodId);
    if (food && actIds.has(actId)) food.eat = [actId];
  }
  if (actIds.has('eatdone')) for (const f of foods) f.done = ['eatdone'];

  // 旧主题读取时会按字段补默认值（旧 pet-themes.cjs 的 cleanBehavior），这里照样补上
  const b = theme.behavior && typeof theme.behavior === 'object' ? theme.behavior : {};
  const cel = b.celebrate && typeof b.celebrate === 'object' ? b.celebrate : {};
  const orDefault = (picked, id) => (picked.length ? picked : [id]);
  const random = Array.isArray(b.random) ? b.random : [{ state: 'play', minMinutes: 30, maxMinutes: 45, seconds: 6 }];
  const behavior = {
    idle: orDefault(pickSingle(b.idle, actions), 'idle'),
    focus: orDefault(pickSingle(b.focus, actions), 'focus'),
    paused: pickSingle(b.paused, actions),
    break: pickSingle(b.break, actions),
    celebrate: { actions: orDefault(pickSingle(cel.state, actions), 'celebrate'), seconds: cel.seconds ?? 6 },
    random: random.map((r) => ({
      actions: pickSingle(r && r.state, actions),
      minMinutes: r && r.minMinutes,
      maxMinutes: r && r.maxMinutes,
      seconds: r && r.seconds,
    })),
    schedule: (Array.isArray(b.schedule) ? b.schedule : []).map((r) => ({
      from: r && r.from,
      to: r && r.to,
      actions: pickSingle(r && r.state, actions),
    })),
  };

  const figure = {
    schemaVersion: 1,
    id: theme.id,
    name: theme.name,
    version: '1.0.0',
    author: '',
    description: '',
    pixelated: theme.pixelated === true || usesCatArt,
    size: theme.size,
    texts: cat.texts,
    actions,
    slots,
    behavior,
    foods,
  };
  return { figure, copy };
}

/** 迁移一个主题目录；目标已存在则跳过（返回 done:false）。 */
function migrateOne(themeDir, figuresRoot, cat, catDir) {
  const theme = readJson(path.join(themeDir, 'theme.json'));
  if (typeof theme.id !== 'string') throw new Error('theme.json 缺少 id');
  const target = path.join(figuresRoot, theme.id);
  if (fs.existsSync(target)) return { id: theme.id, done: false };

  const { figure, copy } = convert(theme, cat, themeDir, catDir);
  const tmp = path.join(figuresRoot, `.migrating-${theme.id}`);
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  try {
    const names = new Set();
    for (const c of copy) {
      fs.copyFileSync(c.from, path.join(tmp, c.name));
      names.add(c.name);
    }
    const cleaned = cleanFigure(figure, { files: names });
    fs.writeFileSync(path.join(tmp, 'figure.json'), JSON.stringify(cleaned, null, 2));
    fs.renameSync(tmp, target);
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
  return { id: theme.id, done: true };
}

function migrateThemes({ oldRoot, figuresRoot, catDir, log = console }) {
  const migrated = [];
  if (!oldRoot || !fs.existsSync(oldRoot)) return { migrated };
  const cat = readJson(path.join(catDir, 'figure.json'));
  fs.mkdirSync(figuresRoot, { recursive: true });
  const warn = (msg) => (log.warn || log.log).call(log, `[figure-migrate] ${msg}`);
  let allOk = true;
  for (const entry of fs.readdirSync(oldRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith('custom-')) continue;
    try {
      const r = migrateOne(path.join(oldRoot, entry.name), figuresRoot, cat, catDir);
      if (r.done) migrated.push(r.id);
    } catch (e) {
      allOk = false;
      warn(`${entry.name} 迁移失败：${e && e.message}`);
    }
  }
  if (allOk) {
    try {
      fs.renameSync(oldRoot, `${oldRoot}.migrated`);
    } catch (e) {
      warn(`重命名旧目录失败：${e && e.message}`);
    }
  }
  return { migrated };
}

module.exports = { migrateThemes, legacyThemeToFigureId };
