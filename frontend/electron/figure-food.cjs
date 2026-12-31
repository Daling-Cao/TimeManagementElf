// Per-figure food inventory and rewards (<dataRoot>/figures/figure-food.json).
// { awarded: [keys], figures: { <figureId>: { <foodId>: { units, servings, earned, fed } } } }
// Kept free of require('electron') so it runs under plain Node.
//
// The inventory must never be lost: only a missing file (ENOENT) starts empty. An unparseable
// file is moved aside to figure-food.json.corrupt-<ts> first; a file that exists but cannot be
// read (EACCES / EBUSY / EPERM on OneDrive, antivirus, network folders) puts the module into a
// read-only "broken" state for this run: nothing is saved, so the real file is never overwritten.
const fs = require('node:fs');
const path = require('node:path');
const log = require('./logger.cjs');

const MAX_KEYS = 3000;
const FIELDS = ['units', 'servings', 'earned', 'fed'];
const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);

let file = '';
let data = fresh();
let broken = false;

function fresh() {
  return { awarded: [], figures: {} };
}

function num(v) {
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** raw.figures → { figureId: { foodId: { units, servings, earned, fed } } }, everything else dropped */
function cleanFigures(raw) {
  const out = {};
  if (!isObj(raw)) return out;
  for (const [figureId, foods] of Object.entries(raw)) {
    if (RESERVED.has(figureId) || !isObj(foods)) continue;
    const fig = {};
    for (const [foodId, e] of Object.entries(foods)) {
      if (RESERVED.has(foodId) || !isObj(e)) continue;
      fig[foodId] = Object.fromEntries(FIELDS.map((k) => [k, num(e[k])]));
    }
    if (Object.keys(fig).length > 0) out[figureId] = fig;
  }
  return out;
}

function moveAside(reason) {
  const backup = `${file}.corrupt-${Date.now()}`;
  try {
    fs.renameSync(file, backup);
    log.error('figure-food', 'Inventory file was unreadable; moved aside and starting empty', { file, backup, reason });
  } catch (error) {
    broken = true;
    log.error('figure-food', 'Inventory file is unreadable and could not be moved aside; not saving this run', {
      file,
      reason,
      error,
    });
  }
}

function init(f) {
  file = f;
  data = fresh();
  broken = false;
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') return;
    broken = true;
    log.error('figure-food', 'Could not read inventory; not saving this run so it is not overwritten', { file, error });
    return;
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    moveAside(error.message);
    return;
  }
  if (!isObj(raw)) {
    moveAside('not an object');
    return;
  }
  data.awarded = Array.isArray(raw.awarded) ? raw.awarded.filter((k) => typeof k === 'string') : [];
  data.figures = cleanFigures(raw.figures);
}

function setFile(f) {
  init(f);
}

/** @returns {boolean} true when written */
function save() {
  if (!file) return false;
  if (broken) {
    log.warn('figure-food', 'Inventory is read-only this run (file could not be read); change not saved', { file });
    return false;
  }
  const tmp = `${file}.tmp`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, file);
    return true;
  } catch (error) {
    log.error('figure-food', 'Could not save inventory', { file, error });
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      // ignore
    }
    return false;
  }
}

function entry(figureId, foodId) {
  const fig = (data.figures[figureId] ||= {});
  const e = (fig[foodId] ||= {});
  for (const k of FIELDS) e[k] = num(e[k]);
  return e;
}

function snapshot(fig) {
  return {
    figureId: fig.id,
    foods: (fig.foods || []).map((f) => {
      const e = entry(fig.id, f.id);
      return {
        id: f.id,
        name: f.name,
        unit: f.unit,
        emoji: f.emoji,
        units: e.units,
        servings: e.servings,
        fed: e.fed,
        earned: e.earned,
      };
    }),
  };
}

function trimKeys() {
  if (data.awarded.length > MAX_KEYS) data.awarded.splice(0, data.awarded.length - MAX_KEYS);
}

function award(trigger, key, fig) {
  const id = `${trigger}:${String(key || '')}`;
  const granted = [];
  if (!key || data.awarded.includes(id)) return { granted, inventory: snapshot(fig) };
  for (const f of fig.foods || []) {
    const amount = (f.earnedBy || [])
      .filter((e) => e.trigger === trigger)
      .reduce((s, e) => s + num(e.amount), 0);
    if (amount > 0) granted.push({ foodId: f.id, units: amount });
  }
  if (granted.length) {
    for (const g of granted) {
      const e = entry(fig.id, g.foodId);
      e.units += g.units;
      e.earned += g.units;
    }
    data.awarded.push(id);
    trimKeys();
    save();
    log.info('figure-food', 'Reward granted', { figureId: fig.id, trigger, key, granted });
  }
  return { granted, inventory: snapshot(fig) };
}

/** Eat one serving: an opened serving first, else open one unit into servingsPerUnit servings. */
function consume(fig, foodId) {
  const def = (fig.foods || []).find((f) => f.id === foodId);
  if (!def) return false;
  const e = entry(fig.id, foodId);
  if (e.servings > 0) {
    e.servings -= 1;
  } else if (e.units > 0) {
    e.units -= 1;
    e.servings += Math.max(1, num(def.servingsPerUnit)) - 1;
  } else {
    return false;
  }
  e.fed += 1;
  save();
  return true;
}

/**
 * Moves the inventory of a retired figure to another one (added to what is already there).
 * @returns {boolean} true when something was moved and saved
 */
function moveInventory(fromId, toId) {
  const from = data.figures[fromId];
  if (broken || !from || fromId === toId) return false;
  const before = JSON.stringify(data);
  for (const foodId of Object.keys(from)) {
    const src = entry(fromId, foodId);
    const dst = entry(toId, foodId);
    for (const k of FIELDS) dst[k] += src[k];
  }
  delete data.figures[fromId];
  if (save()) return true;
  data = JSON.parse(before);
  return false;
}

/** Adds an old cat-food.json inventory to figureId. @returns {boolean} true when saved */
function importLegacy(old, figureId) {
  if (broken || !isObj(old)) return false;
  const t = entry(figureId, 'treat');
  const k = entry(figureId, 'kibble');
  t.units += num(old.treats);
  k.servings += num(old.servings);
  t.fed += num(old.fedTreats);
  k.fed += num(old.fedMeals);
  t.earned += num(old.treatsEarned);
  k.earned += num(old.packsEarned);
  for (const key of Array.isArray(old.awarded) ? old.awarded : []) {
    const m = typeof key === 'string' ? /^(treat|kibble):(.+)$/.exec(key) : null;
    if (!m) continue;
    const id = `${m[1] === 'treat' ? 'pomodoro' : 'task'}:${m[2]}`;
    if (!data.awarded.includes(id)) data.awarded.push(id);
  }
  trimKeys();
  return save();
}

/**
 * Imports this machine's old userData/cat-food.json once: after a successful save the file is
 * renamed to cat-food.json.imported, so it can never be imported twice (even if settings are wiped),
 * while another PC sharing the data folder still imports its own file.
 * @returns {'imported'|'missing'|'invalid'|'retry'}
 */
function importLegacyFile(legacyFile, figureId) {
  let text;
  try {
    text = fs.readFileSync(legacyFile, 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') return 'missing';
    log.warn('figure-food', 'Could not read legacy cat-food.json; will retry', { error: error && error.message });
    return 'retry';
  }
  let old;
  try {
    old = JSON.parse(text);
  } catch (error) {
    log.warn('figure-food', 'Legacy cat-food.json is not valid JSON; kept, not imported', { error: error.message });
    return 'invalid';
  }
  if (!isObj(old)) return 'invalid';
  if (broken) return 'retry';
  const before = JSON.stringify(data);
  if (!importLegacy(old, figureId)) {
    data = JSON.parse(before);
    return 'retry';
  }
  try {
    fs.renameSync(legacyFile, `${legacyFile}.imported`);
  } catch (error) {
    // Imported but not renamed: the caller clears its pending flag, so this machine will not import again.
    log.warn('figure-food', 'Could not rename legacy cat-food.json after import', { error: error.message });
  }
  return 'imported';
}

module.exports = { init, setFile, award, consume, snapshot, moveInventory, importLegacy, importLegacyFile, MAX_KEYS };
