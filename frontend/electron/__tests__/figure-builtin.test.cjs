const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DEFAULT_FIGURE_ID, cleanFigure } = require('../figure-schema.cjs');

const root = path.join(__dirname, '..', '..', 'public', 'figures');
const dir = path.join(root, DEFAULT_FIGURE_ID);

test('built-in default figure is already clean', () => {
  const json = JSON.parse(fs.readFileSync(path.join(dir, 'figure.json'), 'utf8'));
  const files = new Set(fs.readdirSync(dir));
  assert.deepStrictEqual(cleanFigure(json, { files }), json);
  assert.equal(json.id, DEFAULT_FIGURE_ID);
  // 被拖着时有专门的「被拎起来」动作，不显示睡觉的闲置图
  assert.deepEqual(json.slots.drag, ['drag']);
});

test('the default figure is the only built-in one', () => {
  const dirs = fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  assert.deepEqual(dirs, [DEFAULT_FIGURE_ID]);
});
