const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { migrateThemes, legacyThemeToFigureId } = require('../figure-migrate.cjs');

const FIXTURE = path.join(__dirname, 'fixtures', 'pet-themes');
const CAT_DIR = path.join(__dirname, '..', '..', 'public', 'figures', 'xiaobai');

function setup() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'figmig-'));
  const oldRoot = path.join(tmp, 'pet-themes');
  fs.cpSync(FIXTURE, oldRoot, { recursive: true });
  const figuresRoot = path.join(tmp, 'figures');
  return { tmp, oldRoot, figuresRoot };
}

test('migrates 小白猫-shaped theme', () => {
  const { tmp, oldRoot, figuresRoot } = setup();
  try {
    const r = migrateThemes({ oldRoot, figuresRoot, catDir: CAT_DIR });
    assert.deepEqual(r.migrated, ['custom-abcd1234']);
    const dir = path.join(figuresRoot, 'custom-abcd1234');
    const fig = JSON.parse(fs.readFileSync(path.join(dir, 'figure.json'), 'utf8'));
    const old = JSON.parse(fs.readFileSync(path.join(`${oldRoot}.migrated`, 'custom-abcd1234', 'theme.json'), 'utf8'));
    for (const f of Object.values(old.files)) assert.ok(fs.existsSync(path.join(dir, f)), f);
    assert.equal(Object.values(old.files).length, 18);
    assert.equal(fig.id, 'custom-abcd1234');
    assert.equal(fig.name, '小白猫');
    assert.equal(fig.size, 190);
    assert.equal(fig.version, '1.0.0');
    assert.equal(fig.texts.noun, '小白猫');
    assert.deepEqual(fig.slots.jumpstart, ['jumpstart']);
    assert.deepEqual(fig.actions.jumpstart.files, { l: 'act-jumpstart-l-mwp9t36t.gif' });
    assert.deepEqual(fig.actions.walk.files, { l: 'act-walk-l-mwnrbi0o.gif', r: 'act-walk-r-mwnrbka1.gif' });
    assert.equal(fig.actions['s-3qgw24kxq'].name, '坐着');
    assert.equal(fig.actions.walk.name, '走路');
    assert.deepEqual(fig.behavior.idle, ['idle']);
    assert.deepEqual(fig.behavior.paused, []);
    assert.deepEqual(fig.behavior.celebrate, { actions: ['celebrate'], seconds: 6 });
    assert.deepEqual(fig.behavior.random[0].actions, ['play']);
    assert.equal(fig.foods.length, 2);
    assert.ok(fs.existsSync(`${oldRoot}.migrated`));
    assert.ok(!fs.existsSync(oldRoot));
    assert.deepEqual(fs.readdirSync(figuresRoot), ['custom-abcd1234']);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('missing standard upload falls back to the built-in gif', () => {
  const { tmp, oldRoot, figuresRoot } = setup();
  try {
    const tj = path.join(oldRoot, 'custom-abcd1234', 'theme.json');
    const t = JSON.parse(fs.readFileSync(tj, 'utf8'));
    delete t.files.play;
    fs.writeFileSync(tj, JSON.stringify(t));
    migrateThemes({ oldRoot, figuresRoot, catDir: CAT_DIR });
    const dir = path.join(figuresRoot, 'custom-abcd1234');
    const fig = JSON.parse(fs.readFileSync(path.join(dir, 'figure.json'), 'utf8'));
    assert.deepEqual(fig.actions.play.files, { r: 'builtin-play.gif' });
    assert.ok(fs.existsSync(path.join(dir, 'builtin-play.gif')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('failed theme leaves oldRoot for retry; others still migrate', () => {
  const { tmp, oldRoot, figuresRoot } = setup();
  try {
    fs.mkdirSync(path.join(oldRoot, 'custom-broken1'));
    fs.writeFileSync(path.join(oldRoot, 'custom-broken1', 'theme.json'), '{nope');
    const r = migrateThemes({ oldRoot, figuresRoot, catDir: CAT_DIR, log: { warn() {}, log() {} } });
    assert.deepEqual(r.migrated, ['custom-abcd1234']);
    assert.ok(fs.existsSync(oldRoot));
    assert.ok(!fs.existsSync(`${oldRoot}.migrated`));
    assert.ok(!fs.readdirSync(figuresRoot).some((n) => n.startsWith('.migrating')));
    // retry is idempotent for the already-migrated theme
    const r2 = migrateThemes({ oldRoot, figuresRoot, catDir: CAT_DIR, log: { warn() {}, log() {} } });
    assert.deepEqual(r2.migrated, []);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('second run is a no-op', () => {
  const { tmp, oldRoot, figuresRoot } = setup();
  try {
    migrateThemes({ oldRoot, figuresRoot, catDir: CAT_DIR });
    const r = migrateThemes({ oldRoot, figuresRoot, catDir: CAT_DIR });
    assert.deepEqual(r.migrated, []);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('legacyThemeToFigureId', () => {
  assert.equal(legacyThemeToFigureId('pixel'), 'xiaobai');
  assert.equal(legacyThemeToFigureId('pixel-gif'), 'xiaobai');
  assert.equal(legacyThemeToFigureId(''), 'xiaobai');
  assert.equal(legacyThemeToFigureId('custom-abc123'), 'custom-abc123');
});

function migrateEdited(edit) {
  const { tmp, oldRoot, figuresRoot } = setup();
  const tj = path.join(oldRoot, 'custom-abcd1234', 'theme.json');
  const t = JSON.parse(fs.readFileSync(tj, 'utf8'));
  edit(t);
  fs.writeFileSync(tj, JSON.stringify(t));
  try {
    migrateThemes({ oldRoot, figuresRoot, catDir: CAT_DIR });
    return JSON.parse(fs.readFileSync(path.join(figuresRoot, 'custom-abcd1234', 'figure.json'), 'utf8'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

test('theme without behavior gets the old defaults', () => {
  const fig = migrateEdited((t) => delete t.behavior);
  assert.deepEqual(fig.behavior.idle, ['idle']);
  assert.deepEqual(fig.behavior.focus, ['focus']);
  assert.deepEqual(fig.behavior.paused, []);
  assert.deepEqual(fig.behavior.break, []);
  assert.deepEqual(fig.behavior.celebrate, { actions: ['celebrate'], seconds: 6 });
  assert.deepEqual(fig.behavior.random, [{ actions: ['play'], minMinutes: 30, maxMinutes: 45, seconds: 6 }]);
  assert.deepEqual(fig.behavior.schedule, []);
});

test('partial behavior: missing / invalid fields get the old defaults, the rest is kept', () => {
  const fig = migrateEdited((t) => {
    t.behavior = { idle: 's-3qgw24kxq', focus: 'gone-state', celebrate: { seconds: 9 }, random: 'nope' };
  });
  assert.deepEqual(fig.behavior.idle, ['s-3qgw24kxq']);
  assert.deepEqual(fig.behavior.focus, ['focus']);
  assert.deepEqual(fig.behavior.celebrate, { actions: ['celebrate'], seconds: 9 });
  assert.deepEqual(fig.behavior.random, [{ actions: ['play'], minMinutes: 30, maxMinutes: 45, seconds: 6 }]);
  // an explicit empty random list stays empty (the old cleaner kept it too)
  assert.deepEqual(migrateEdited((t) => (t.behavior.random = [])).behavior.random, []);
});

test('pixelated is set when a standard state comes from the built-in figure', () => {
  const fig = migrateEdited((t) => {
    t.pixelated = false;
    delete t.files.play;
  });
  assert.equal(fig.pixelated, true);
  assert.equal(migrateEdited((t) => (t.pixelated = false)).pixelated, false);
});

test('missing focus / celebrate use what the built-in figure does then, without clobbering uploads', () => {
  const fig = migrateEdited((t) => {
    delete t.files.focus;
    delete t.files.celebrate;
  });
  assert.deepEqual(fig.actions.focus.files, { l: 'builtin-focus.gif', r: 'builtin-focus.gif' });
  assert.deepEqual(fig.actions.celebrate.files, { r: 'builtin-play.gif' });
  assert.equal(fig.actions.focus.name, '专注');
  assert.ok(fig.actions.play.files.l && !fig.actions.play.files.l.startsWith('builtin-'));
});
