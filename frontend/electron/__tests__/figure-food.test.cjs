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
  assert.equal(food.importLegacy(legacy, 'cat'), true);
  const inv = food.snapshot(cat());
  const t = find(inv, 'treat');
  const k = find(inv, 'kibble');
  assert.deepEqual([t.units, t.fed, t.earned], [3, 5, 8]);
  assert.deepEqual([k.servings, k.fed, k.earned], [4, 6, 7]);
  assert.equal(food.award('pomodoro', 'session:x', cat()).granted.length, 0);
  assert.equal(food.award('task', 'task:y', cat()).granted.length, 0);
  // no global "imported" flag any more: gating is per machine via cat-food.json -> .imported
  assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).legacyImported, undefined);
  assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).figures.cat.treat.units, 3);
});

test('awarded keys capped at 3000', () => {
  const f = tmpFile();
  food.init(f);
  for (let i = 0; i < 3005; i++) food.award('task', `task:${i}`, cat());
  assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).awarded.length, 3000);
});

// ---- robustness: a file we cannot read or parse is never overwritten ----
const listDir = (f) => fs.readdirSync(path.dirname(f));

test('corrupt JSON -> moved to .corrupt-<ts>, starts empty, saves again', () => {
  const f = tmpFile();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, '{ not json');
  food.init(f);
  const backups = listDir(f).filter((n) => /^figure-food\.json\.corrupt-\d+$/.test(n));
  assert.equal(backups.length, 1);
  assert.equal(fs.readFileSync(path.join(path.dirname(f), backups[0]), 'utf8'), '{ not json');
  assert.equal(find(food.snapshot(cat()), 'treat').units, 0);
  assert.equal(food.award('pomodoro', 'session:1', cat()).granted.length, 1);
  assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).figures.cat.treat.units, 1);
});

test('non-ENOENT read error (EACCES) -> read-only, never overwrites the file', () => {
  const f = tmpFile();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const original = JSON.stringify({ awarded: ['task:old'], figures: { cat: { treat: { units: 9 } } } });
  fs.writeFileSync(f, original);
  const real = fs.readFileSync;
  fs.readFileSync = function (p, ...rest) {
    if (p === f) throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    return real.call(this, p, ...rest);
  };
  try {
    food.init(f);
  } finally {
    fs.readFileSync = real;
  }
  food.award('pomodoro', 'session:1', cat());
  food.consume(cat(), 'treat');
  assert.equal(fs.readFileSync(f, 'utf8'), original);
  assert.ok(!fs.existsSync(f + '.tmp'));
  assert.equal(food.importLegacy({ treats: 1 }, 'cat'), false);
  assert.equal(fs.readFileSync(f, 'utf8'), original);
});

test('figures are sanitized: non-object figures / entries dropped, numbers cleaned', () => {
  const f = tmpFile();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(
    f,
    JSON.stringify({
      awarded: ['task:a', 5],
      figures: { cat: { treat: { units: 2.7, servings: -1, fed: 'x' }, kibble: 'bad', arr: [1] }, dog: 'bad', list: [1, 2] },
    }),
  );
  food.init(f);
  food.award('pomodoro', 'session:z', cat());
  const saved = JSON.parse(fs.readFileSync(f, 'utf8'));
  assert.deepEqual(Object.keys(saved.figures), ['cat']);
  assert.deepEqual(saved.figures.cat.treat, { units: 3, servings: 0, earned: 1, fed: 0 });
  assert.equal(saved.figures.cat.arr, undefined);
  assert.deepEqual(saved.awarded, ['task:a', 'pomodoro:session:z']);
});

// ---- legacy cat-food.json: gated per machine by the file itself ----
function legacyFile(content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ffl-'));
  const p = path.join(dir, 'cat-food.json');
  if (content !== undefined) fs.writeFileSync(p, typeof content === 'string' ? content : JSON.stringify(content));
  return p;
}

test('importLegacyFile imports, renames to .imported; second PC file still imported', () => {
  const f = tmpFile();
  food.init(f);
  const pc1 = legacyFile({ treats: 2, awarded: ['treat:session:a'] });
  assert.equal(food.importLegacyFile(pc1, 'cat'), 'imported');
  assert.ok(!fs.existsSync(pc1));
  assert.ok(fs.existsSync(pc1 + '.imported'));
  assert.equal(food.importLegacyFile(pc1, 'cat'), 'missing');
  // shared data folder, other PC: its own cat-food.json is not skipped
  const pc2 = legacyFile({ treats: 5, awarded: ['treat:session:a', 'treat:session:b'] });
  assert.equal(food.importLegacyFile(pc2, 'cat'), 'imported');
  assert.equal(find(food.snapshot(cat()), 'treat').units, 7);
  const saved = JSON.parse(fs.readFileSync(f, 'utf8'));
  assert.deepEqual(saved.awarded, ['pomodoro:session:a', 'pomodoro:session:b']);
  assert.equal(saved.legacyImported, undefined);
});

test('importLegacyFile: missing / invalid / unwritable inventory', () => {
  const f = tmpFile();
  food.init(f);
  assert.equal(food.importLegacyFile(legacyFile(), 'cat'), 'missing');
  const bad = legacyFile('{oops');
  assert.equal(food.importLegacyFile(bad, 'cat'), 'invalid');
  assert.ok(fs.existsSync(bad), 'unparseable legacy file is kept');
  // inventory cannot be saved -> retry later, legacy file untouched
  const g = tmpFile();
  fs.mkdirSync(path.dirname(g), { recursive: true });
  fs.writeFileSync(g, '{}');
  const real = fs.readFileSync;
  fs.readFileSync = function (p, ...rest) {
    if (p === g) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
    return real.call(this, p, ...rest);
  };
  try {
    food.init(g);
  } finally {
    fs.readFileSync = real;
  }
  const keep = legacyFile({ treats: 1 });
  assert.equal(food.importLegacyFile(keep, 'cat'), 'retry');
  assert.ok(fs.existsSync(keep));
});

test('moveInventory adds a retired figure to the new one, once', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'figfood-')), 'figure-food.json');
  fs.writeFileSync(f, JSON.stringify({
    awarded: ['task:a'],
    figures: { cat: { treat: { units: 3, fed: 1 } }, xiaobai: { treat: { units: 2 } }, mine: { treat: { units: 9 } } },
  }));
  food.init(f);
  assert.equal(food.moveInventory('cat', 'xiaobai'), true);
  assert.equal(food.moveInventory('cat', 'xiaobai'), false);
  const saved = JSON.parse(fs.readFileSync(f, 'utf8'));
  assert.deepEqual(Object.keys(saved.figures).sort(), ['mine', 'xiaobai']);
  assert.deepEqual(saved.figures.xiaobai.treat, { units: 5, servings: 0, earned: 0, fed: 1 });
  assert.deepEqual(saved.awarded, ['task:a']);
});
