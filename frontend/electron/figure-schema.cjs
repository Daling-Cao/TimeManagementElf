'use strict';
// figure.json 清洗：包内的 figure.json（和以后设置页传来的数据）都不完全可信。
// 纯函数，不碰文件系统；安装 / 读取 / 迁移 / 喂食都先过这里。

const SLOTS = require('./figure-slots.json');

const SCHEMA_VERSION = 1;
const TRIGGERS = ['pomodoro', 'task', 'sprint'];
const MOTIONS = ['none', 'breathe', 'bob', 'cheer', 'hop'];
const SLOT_IDS = SLOTS.slots.map((s) => s.id);
/** 内置默认角色：没选角色、或选中的角色不见了时用它。 */
const DEFAULT_FIGURE_ID = 'xiaobai';
const BUILTIN_ART = ['treat', 'kibble'];

const MIN_SIZE = 60;
const MAX_SIZE = 400;
const DEFAULT_SIZE = 190;
const MAX_ACTIONS = 200;
const MAX_FOODS = 20;
const MAX_RULES = 10;
const MAX_REFS = 20;

const FIGURE_ID_RE = /^[a-z0-9-]{3,40}$/;
const ACTION_ID_RE = /^[A-Za-z0-9_-]{1,32}$/;
// 角色包里图片文件名的唯一规则：读包、仓库、elf-figure:// 协议都用它（扩展名不区分大小写，可以有空格）。
const IMAGE_EXTS = ['gif', 'png', 'webp', 'jpg'];
const IMAGE_FILE_RE = /^[A-Za-z0-9._ -]{1,100}\.(gif|png|webp|jpg)$/i;
// 角色包的大小 / 数量限制
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_TOTAL_BYTES = 150 * 1024 * 1024;
const MAX_FILES = 300;
// 整个 zip 文件（手动导入 / 收件文件夹）读入内存前的上限
const MAX_ZIP_BYTES = 200 * 1024 * 1024;
const RESERVED_IDS = new Set(['__proto__', 'constructor', 'prototype']);
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function cleanText(text, fallback, max = 20) {
  const value = String(text ?? '').trim().slice(0, max);
  return value || fallback;
}

function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function isImageFileName(name) {
  return typeof name === 'string' && IMAGE_FILE_RE.test(name) && !name.includes('..');
}

function cleanFileName(name, files) {
  if (!isImageFileName(name)) return '';
  if (files && !files.has(name)) return '';
  return name;
}

function cleanActions(input, files) {
  const out = {};
  if (!isObj(input)) return out;
  for (const id of Object.keys(input).slice(0, MAX_ACTIONS)) {
    const a = input[id];
    if (!ACTION_ID_RE.test(id) || RESERVED_IDS.has(id) || !isObj(a)) continue;
    const fileSrc = isObj(a.files) ? a.files : {};
    const cleaned = { name: cleanText(a.name, id), files: {}, motion: MOTIONS.includes(a.motion) ? a.motion : 'none' };
    for (const side of ['l', 'r']) {
      const f = cleanFileName(fileSrc[side], files);
      if (f) cleaned.files[side] = f;
    }
    if (a.size !== undefined) cleaned.size = clampNumber(a.size, MIN_SIZE, MAX_SIZE, DEFAULT_SIZE);
    out[id] = cleaned;
  }
  return out;
}

function refs(list, actions) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const id of list.slice(0, MAX_REFS)) {
    if (typeof id === 'string' && Object.hasOwn(actions, id) && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

function cleanSlots(input, actions) {
  const out = {};
  if (!isObj(input)) return out;
  for (const id of SLOT_IDS) {
    if (Object.hasOwn(input, id)) out[id] = refs(input[id], actions);
  }
  return out;
}

function cleanBehavior(input, actions) {
  const b = isObj(input) ? input : {};
  const celebrate = isObj(b.celebrate) ? b.celebrate : {};
  return {
    idle: refs(b.idle, actions),
    focus: refs(b.focus, actions),
    paused: refs(b.paused, actions),
    break: refs(b.break, actions),
    celebrate: {
      actions: refs(celebrate.actions, actions),
      seconds: clampNumber(celebrate.seconds, 1, 60, 6),
    },
    random: (Array.isArray(b.random) ? b.random : [])
      .slice(0, MAX_RULES)
      .filter(isObj)
      .map((r) => {
        const minMinutes = clampNumber(r.minMinutes, 1, 1440, 30);
        return {
          actions: refs(r.actions, actions),
          minMinutes,
          maxMinutes: Math.max(minMinutes, clampNumber(r.maxMinutes, 1, 1440, minMinutes + 15)),
          seconds: clampNumber(r.seconds, 1, 60, 6),
        };
      })
      .filter((r) => r.actions.length > 0),
    schedule: (Array.isArray(b.schedule) ? b.schedule : [])
      .slice(0, MAX_RULES)
      .filter((r) => isObj(r) && TIME_RE.test(r.from) && TIME_RE.test(r.to))
      .map((r) => ({ from: r.from, to: r.to, actions: refs(r.actions, actions) }))
      .filter((r) => r.actions.length > 0),
  };
}

function cleanFoods(input, actions, files) {
  const out = [];
  const seen = new Set();
  for (const f of (Array.isArray(input) ? input : []).slice(0, MAX_FOODS)) {
    if (!isObj(f) || typeof f.id !== 'string' || !ACTION_ID_RE.test(f.id) || RESERVED_IDS.has(f.id) || seen.has(f.id)) continue;
    seen.add(f.id);
    const name = cleanText(f.name, f.id, 20);
    const food = {
      id: f.id,
      name,
      unit: cleanText(f.unit, '份', 6),
      emoji: cleanText(f.emoji, '🍖', 8),
      servingsPerUnit: clampNumber(f.servingsPerUnit, 1, 99, 1),
      earnedBy: (Array.isArray(f.earnedBy) ? f.earnedBy : [])
        .slice(0, MAX_RULES)
        .filter((e) => isObj(e) && TRIGGERS.includes(e.trigger))
        .map((e) => ({ trigger: e.trigger, amount: clampNumber(e.amount, 1, 20, 1) })),
      eat: refs(f.eat, actions),
      eatSeconds: clampNumber(f.eatSeconds, 1, 30, 5),
      done: refs(f.done, actions),
      toastEat: cleanText(f.toastEat, `好吃！${name}`, 60),
      toastEmpty: cleanText(f.toastEmpty, `没有${name}啦`, 60),
    };
    const icon = cleanFileName(f.icon, files);
    if (icon) food.icon = icon;
    if (BUILTIN_ART.includes(f.builtinArt)) food.builtinArt = f.builtinArt;
    out.push(food);
  }
  return out;
}

/**
 * @param {object} raw  解析后的 figure.json
 * @param {{ files?: Set<string> }} [opts]  包内实际存在的文件名；给了就丢掉不存在的文件引用
 */
function cleanFigure(raw, opts = {}) {
  if (!isObj(raw)) throw new Error('figure.json 格式不正确');
  if (raw.schemaVersion !== SCHEMA_VERSION) {
    throw new Error(`不支持的 schemaVersion：${String(raw.schemaVersion)}（需要 ${SCHEMA_VERSION}）`);
  }
  if (typeof raw.id !== 'string' || !FIGURE_ID_RE.test(raw.id)) {
    throw new Error('角色 id 不合法（只能用小写字母、数字和 -，3–40 个字符）');
  }
  const files = opts.files instanceof Set ? opts.files : null;
  const name = cleanText(raw.name, raw.id, 40);
  const texts = isObj(raw.texts) ? raw.texts : {};
  const noun = cleanText(texts.noun, name, 12);
  const actions = cleanActions(raw.actions, files);

  return {
    schemaVersion: SCHEMA_VERSION,
    id: raw.id,
    name,
    version: cleanText(raw.version, '1.0.0', 20),
    author: cleanText(raw.author, '', 40),
    description: cleanText(raw.description, '', 200),
    pixelated: raw.pixelated === true,
    size: clampNumber(raw.size, MIN_SIZE, MAX_SIZE, DEFAULT_SIZE),
    texts: {
      noun,
      feedMenu: cleanText(texts.feedMenu, `🍖 喂${noun}`, 24),
      teaseMenu: cleanText(texts.teaseMenu, `🦋 逗${noun}模式`, 24),
    },
    actions,
    slots: cleanSlots(raw.slots, actions),
    behavior: cleanBehavior(raw.behavior, actions),
    foods: cleanFoods(raw.foods, actions, files),
  };
}

module.exports = {
  SCHEMA_VERSION,
  TRIGGERS,
  MOTIONS,
  SLOT_IDS,
  IMAGE_EXTS,
  IMAGE_FILE_RE,
  MAX_FILE_BYTES,
  MAX_TOTAL_BYTES,
  MAX_FILES,
  MAX_ZIP_BYTES,
  isImageFileName,
  DEFAULT_FIGURE_ID,
  cleanFigure,
  clampNumber,
  cleanText,
  TIME_RE,
};
