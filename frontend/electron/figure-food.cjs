// Per-figure food inventory and rewards (<dataRoot>/figures/figure-food.json).
// { awarded: [keys], legacyImported, figures: { <figureId>: { <foodId>: { units, servings, earned, fed } } } }
// Kept free of require('electron') so it runs under plain Node.
const fs = require('node:fs');
const path = require('node:path');
const log = require('./logger.cjs');

const MAX_KEYS = 3000;

let file = '';
let data = fresh();

function fresh() {
  return { awarded: [], legacyImported: false, figures: {} };
}

function num(v) {
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

function init(f) {
  file = f;
  data = fresh();
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (raw && typeof raw === 'object') {
      data.awarded = Array.isArray(raw.awarded) ? raw.awarded.filter((k) => typeof k === 'string') : [];
      data.legacyImported = raw.legacyImported === true;
      if (raw.figures && typeof raw.figures === 'object') data.figures = raw.figures;
    }
  } catch {
    data = fresh();
  }
}

function setFile(f) {
  init(f);
}

function save() {
  if (!file) return;
  const tmp = `${file}.tmp`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, file);
  } catch (error) {
    log.error('figure-food', 'Could not save inventory', { file, error });
  }
}

function entry(figureId, foodId) {
  const fig = (data.figures[figureId] ||= {});
  const e = (fig[foodId] ||= {});
  for (const k of ['units', 'servings', 'earned', 'fed']) e[k] = num(e[k]);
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

function importLegacy(old, figureId) {
  if (data.legacyImported || !old || typeof old !== 'object') return;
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
  data.legacyImported = true;
  save();
}

module.exports = { init, setFile, award, consume, snapshot, importLegacy, MAX_KEYS };
