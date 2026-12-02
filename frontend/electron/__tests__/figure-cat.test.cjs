const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { cleanFigure } = require('../figure-schema.cjs');

const dir = path.join(__dirname, '..', '..', 'public', 'figures', 'cat');

test('cat figure is already clean', () => {
  const json = JSON.parse(fs.readFileSync(path.join(dir, 'figure.json'), 'utf8'));
  const files = new Set(fs.readdirSync(dir));
  assert.deepStrictEqual(cleanFigure(json, { files }), json);
  assert.equal(json.id, 'cat');
  assert.equal(Object.keys(json.actions).length, 4);
});
