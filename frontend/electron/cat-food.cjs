// 喂猫奖励库存（userData/cat-food.json）。
//   · 一次完整的番茄钟倒计时走完并写入工作记录 → 猫条 ×1
//   · 完成一个任务 → 猫粮 ×1 小包，够小猫吃 2 次
// 每笔奖励带一个唯一 key（会话 id / 任务 id），重复上报（比如任务反复勾选完成）不会重复发放。
const fs = require('node:fs');
const path = require('node:path');
const log = require('./logger.cjs');

const SERVINGS_PER_PACK = 2;
const MAX_KEYS = 3000;

let file = '';
let data = fresh();

function fresh() {
  return { treats: 0, servings: 0, packsEarned: 0, treatsEarned: 0, fedTreats: 0, fedMeals: 0, awarded: [] };
}

function init(app) {
  file = path.join(app.getPath('userData'), 'cat-food.json');
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    data = { ...fresh(), ...raw, awarded: Array.isArray(raw.awarded) ? raw.awarded : [] };
  } catch {
    data = fresh();
  }
}

function save() {
  try {
    fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
  } catch (error) {
    log.error('cat-food', 'Could not save inventory', { file, error });
  }
}

function snapshot() {
  return {
    treats: data.treats,
    servings: data.servings,
    packs: Math.ceil(data.servings / SERVINGS_PER_PACK),
    fedTreats: data.fedTreats,
    fedMeals: data.fedMeals,
    treatsEarned: data.treatsEarned,
    packsEarned: data.packsEarned,
  };
}

/** @returns {{ granted: boolean, inventory: ReturnType<typeof snapshot> }} */
function award(kind, key) {
  const id = `${kind}:${String(key || '')}`;
  if (!key || (kind !== 'treat' && kind !== 'kibble') || data.awarded.includes(id)) {
    return { granted: false, inventory: snapshot() };
  }
  data.awarded.push(id);
  if (data.awarded.length > MAX_KEYS) data.awarded.splice(0, data.awarded.length - MAX_KEYS);
  if (kind === 'treat') {
    data.treats += 1;
    data.treatsEarned += 1;
  } else {
    data.servings += SERVINGS_PER_PACK;
    data.packsEarned += 1;
  }
  save();
  log.info('cat-food', 'Reward granted', { kind, key, ...snapshot() });
  return { granted: true, inventory: snapshot() };
}

/** 喂一次：猫条用掉 1 根，猫粮用掉 1 次的量。库存不够返回 false。 */
function consume(kind) {
  if (kind === 'treat' && data.treats > 0) {
    data.treats -= 1;
    data.fedTreats += 1;
  } else if (kind === 'kibble' && data.servings > 0) {
    data.servings -= 1;
    data.fedMeals += 1;
  } else {
    return false;
  }
  save();
  return true;
}

module.exports = { init, award, consume, snapshot, SERVINGS_PER_PACK };
