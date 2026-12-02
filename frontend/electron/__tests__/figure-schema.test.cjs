const test = require('node:test');
const assert = require('node:assert/strict');
const { cleanFigure, SCHEMA_VERSION } = require('../figure-schema.cjs');

const base = (extra = {}) => ({
  schemaVersion: SCHEMA_VERSION,
  id: 'my-figure',
  name: '测试',
  actions: { a: { name: 'A', files: { l: 'a.gif' } } },
  ...extra,
});
const food = (extra = {}) => ({ id: 'pizza', name: '披萨', eat: ['a'], ...extra });

test('drops references to missing actions', () => {
  const f = cleanFigure(
    base({
      slots: { walk: ['a', 'zz'] },
      behavior: { idle: ['zz'] },
      foods: [food({ eat: ['zz'] })],
    }),
  );
  assert.deepEqual(f.slots.walk, ['a']);
  assert.deepEqual(f.behavior.idle, []);
  assert.deepEqual(f.foods[0].eat, []);
});

test('drops action files not present when opts.files given', () => {
  const f = cleanFigure(base({ actions: { a: { files: { l: 'x.gif' } } } }), { files: new Set() });
  assert.ok(f.actions.a);
  assert.deepEqual(f.actions.a.files, {});
});

test('clamps numbers', () => {
  assert.equal(cleanFigure(base({ size: 9999 })).size, 400);
  assert.equal(cleanFigure(base({ size: 'x' })).size, 190);
  assert.equal(cleanFigure(base({ foods: [food({ servingsPerUnit: 0 })] })).foods[0].servingsPerUnit, 1);
  assert.equal(cleanFigure(base({ foods: [food({ eatSeconds: 999 })] })).foods[0].eatSeconds, 30);
});

test('rejects bad id and schema', () => {
  assert.throws(() => cleanFigure(base({ id: '../x' })), /id/);
  assert.throws(() => cleanFigure(base({ schemaVersion: 2 })), /schemaVersion|版本/);
});

test('drops unknown trigger and slot', () => {
  const f = cleanFigure(
    base({
      slots: { fly: ['a'], walk: ['a'] },
      foods: [food({ earnedBy: [{ trigger: 'lottery', amount: 1 }] })],
    }),
  );
  assert.deepEqual(f.foods[0].earnedBy, []);
  assert.equal('fly' in f.slots, false);
  assert.deepEqual(f.slots.walk, ['a']);
});

test('rejects prototype-polluting ids', () => {
  const raw = JSON.parse(
    '{"schemaVersion":1,"id":"my-figure","actions":{"__proto__":{"name":"x"},"constructor":{"name":"y"},"prototype":{"name":"z"},"ok":{"name":"ok"}},' +
      '"foods":[{"id":"__proto__","name":"p"},{"id":"constructor","name":"c"},{"id":"pizza","name":"p"}]}',
  );
  const proto = Object.getPrototypeOf({});
  const f = cleanFigure(raw);
  assert.deepEqual(Object.keys(f.actions), ['ok']);
  assert.equal(Object.getPrototypeOf(f.actions), proto);
  assert.equal(Object.hasOwn(f.actions, '__proto__'), false);
  assert.deepEqual(f.foods.map((x) => x.id), ['pizza']);
});

test('only image files are accepted for action files and food icon', () => {
  const f = cleanFigure(
    base({
      actions: { a: { files: { l: 'figure.json', r: 'ok.png' } } },
      foods: [food({ icon: 'figure.json' })],
    }),
  );
  assert.deepEqual(f.actions.a.files, { r: 'ok.png' });
  assert.equal('icon' in f.foods[0], false);
});
