const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const food = require('../figure-food.cjs');

function tmpFile() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ff-')), 'figures', 'figure-food.json');
}
const mk = (id, foods) => ({
  id,
  foods: foods.map(([fid, spu, trig]) => ({
    id: fid,
    name: fid,
    unit: 'x',
    emoji: '*',
    servingsPerUnit: spu,
    earnedBy: trig ? [{ trigger: trig, amount: 1 }] : [],
  })),
});
const cat = () =>
  mk('cat', [
    ['treat', 1, 'pomodoro'],
    ['kibble', 2, 'task'],
  ]);
const find = (inv, id) => inv.foods.find((f) => f.id === id);

test('awards only matching foods of active figure', () => {
  food.init(tmpFile());
  const r = food.award('pomodoro', 'session:1', cat());
  assert.deepEqual(r.granted, [{ foodId: 'treat', units: 1 }]);
  assert.equal(find(r.inventory, 'treat').units, 1);
  assert.equal(find(r.inventory, 'treat').earned, 1);
  assert.equal(find(r.inventory, 'kibble').units, 0);
});

test('no matching food -> not recorded', () => {
  food.init(tmpFile());
  assert.equal(food.award('sprint', 'sprint:t:1', cat()).granted.length, 0);
  const dog = mk('dog', [['bone', 1, 'sprint']]);
  assert.equal(food.award('sprint', 'sprint:t:1', dog).granted.length, 1);
});

test('same key twice -> second not granted', () => {
  food.init(tmpFile());
  assert.equal(food.award('task', 'task:a', cat()).granted.length, 1);
  assert.equal(food.award('task', 'task:a', cat()).granted.length, 0);
  assert.equal(find(food.snapshot(cat()), 'kibble').units, 1);
});

test('consume uses servings across units', () => {
  food.init(tmpFile());
  food.award('task', 'task:a', cat());
  assert.equal(food.consume(cat(), 'kibble'), true);
  assert.equal(find(food.snapshot(cat()), 'kibble').servings, 1);
  assert.equal(food.consume(cat(), 'kibble'), true);
  assert.equal(food.consume(cat(), 'kibble'), false);
  const k = find(food.snapshot(cat()), 'kibble');
  assert.equal(k.fed, 2);
  assert.equal(k.units, 0);
  assert.equal(food.consume(cat(), 'nope'), false);
});

test('inventory kept per figure, persisted, setFile reloads', () => {
  const f = tmpFile();
  food.init(f);
  food.award('pomodoro', 'session:1', cat());
  const dog = mk('dog', [['treat', 1, 'pomodoro']]);
  assert.equal(find(food.snapshot(dog), 'treat').units, 0);
  food.init(tmpFile());
  assert.equal(find(food.snapshot(cat()), 'treat').units, 0);
  food.setFile(f);
  assert.equal(find(food.snapshot(cat()), 'treat').units, 1);
  assert.equal(food.snapshot(cat()).figureId, 'cat');
  assert.ok(!fs.existsSync(f + '.tmp'));
});

test('snapshot hides foods the figure no longer defines but keeps them', () => {
  const f = tmpFile();
  food.init(f);
  food.award('task', 'task:a', cat());
  const noKibble = mk('cat', [['treat', 1, 'pomodoro']]);
  assert.equal(food.snapshot(noKibble).foods.length, 1);
  assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).figures.cat.kibble.units, 1);
});

test('importLegacy maps counts and keys', () => {
  const f = tmpFile();
  food.init(f);
  const legacy = {
    treats: 3,
    servings: 4,
    fedTreats: 5,
    fedMeals: 6,
    treatsEarned: 8,
    packsEarned: 7,
    awarded: ['treat:session:x', 'kibble:task:y'],
  };
  food.importLegacy(legacy, 'cat');
  const inv = food.snapshot(cat());
  const t = find(inv, 'treat');
  const k = find(inv, 'kibble');
  assert.deepEqual([t.units, t.fed, t.earned], [3, 5, 8]);
  assert.deepEqual([k.servings, k.fed, k.earned], [4, 6, 7]);
  assert.equal(food.award('pomodoro', 'session:x', cat()).granted.length, 0);
  assert.equal(food.award('task', 'task:y', cat()).granted.length, 0);
  food.importLegacy(legacy, 'cat');
  assert.equal(find(food.snapshot(cat()), 'treat').units, 3);
  assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).legacyImported, true);
});

test('awarded keys capped at 3000', () => {
  const f = tmpFile();
  food.init(f);
  for (let i = 0; i < 3005; i++) food.award('task', `task:${i}`, cat());
  assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).awarded.length, 3000);
});
