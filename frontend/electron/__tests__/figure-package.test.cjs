'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { zip: zipMap } = require('../zip.cjs');
const zipSync = (o) => zipMap(new Map(Object.entries(o)));
const strToU8 = (t) => new Uint8Array(Buffer.from(t));
const { readPackage, writeFigureDir, exportFigure, isImage } = require('../figure-package.cjs');

const GIF = Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0, 0, 0x3b]);
const EXE = Uint8Array.from([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0]);

function fig(over = {}) {
  return { schemaVersion: 1, id: 'demo', name: 'Demo', version: '1.0.0', actions: { walk: { name: 'walk', files: { l: 'walk.gif' } } }, ...over };
}
function zip(entries, figure = fig()) {
  const data = { 'figure.json': strToU8(JSON.stringify(figure)), 'walk.gif': GIF, ...entries };
  for (const k of Object.keys(data)) if (data[k] === null) delete data[k];
  return zipSync(data);
}
function tmpRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'figpkg-'));
}
const reserved = new Set();

test('installs a valid package', () => {
  const root = tmpRoot();
  const r = writeFigureDir(root, readPackage(zip({})), { reservedIds: reserved });
  assert.equal(r.id, 'demo');
  assert.ok(fs.existsSync(path.join(root, 'demo', 'figure.json')));
  assert.ok(fs.existsSync(path.join(root, 'demo', 'walk.gif')));
});

const bad = {
  'path traversal': () => zip({ '../evil.gif': GIF }),
  'nested entry': () => zip({ 'a/b.gif': GIF }),
  'fake gif': () => zip({ 'x.gif': EXE }),
  'missing figure.json': () => zipSync({ 'walk.gif': GIF }),
  'schemaVersion 2': () => zip({}, fig({ schemaVersion: 2 })),
  '301 files': () => {
    const e = {};
    for (let i = 0; i < 300; i++) e[`f${i}.gif`] = GIF;
    return zip(e);
  },
  'extra json entry': () => zip({ 'other.json': strToU8('{}') }),
  'disallowed extension': () => zip({ 'run.exe': EXE }),
  'absolute name': () => zip({ '/abs.gif': GIF }),
  'backslash name': () => zip({ 'a\\b.gif': GIF }),
  'oversize file': () => zip({ 'big.gif': Uint8Array.from({ length: 20 * 1024 * 1024 + 1 }, (_, i) => (i < 6 ? 'GIF89a'.charCodeAt(i) : 0)) }),
  'not a zip': () => EXE,
};
for (const [name, make] of Object.entries(bad)) {
  test(`rejects ${name}`, () => {
    const root = tmpRoot();
    assert.throws(() => writeFigureDir(root, readPackage(make()), { reservedIds: reserved }));
    assert.deepEqual(fs.readdirSync(root), []);
  });
}

test('backs up previous version', () => {
  const root = tmpRoot();
  writeFigureDir(root, readPackage(zip({}, fig({ version: '1.0.0' }))), { reservedIds: reserved });
  writeFigureDir(root, readPackage(zip({}, fig({ version: '2.0.0' }))), { reservedIds: reserved });
  const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8')).version;
  assert.equal(read(path.join(root, '.backup', 'demo', 'figure.json')), '1.0.0');
  assert.equal(read(path.join(root, 'demo', 'figure.json')), '2.0.0');
  assert.deepEqual(fs.readdirSync(root).filter((n) => n.startsWith('.tmp-')), []);
});

test('reserved id gets suffix', () => {
  const root = tmpRoot();
  const r = writeFigureDir(root, readPackage(zip({}, fig({ id: 'cat' }))), { reservedIds: new Set(['cat']) });
  assert.equal(r.id, 'cat-2');
  assert.equal(JSON.parse(fs.readFileSync(path.join(r.dir, 'figure.json'), 'utf8')).id, 'cat-2');
});

test('export round-trips', () => {
  const root = tmpRoot();
  const { dir } = writeFigureDir(root, readPackage(zip({})), { reservedIds: reserved });
  fs.mkdirSync(path.join(dir, '.local-edits'));
  fs.writeFileSync(path.join(dir, '.local-edits', 'x.json'), '{}');
  const a = readPackage(zip({}));
  const b = readPackage(exportFigure(dir));
  assert.deepEqual(b.figure, a.figure);
  assert.deepEqual([...b.files.keys()].sort(), [...a.files.keys()].sort());
});

test('isImage checks magic bytes', () => {
  assert.equal(isImage(GIF, 'gif'), true);
  assert.equal(isImage(EXE, 'gif'), false);
  assert.equal(isImage(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'png'), true);
  assert.equal(isImage(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]), 'jpg'), true);
  const webp = Uint8Array.from([...'RIFF'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WEBP'].map((c) => c.charCodeAt(0))));
  assert.equal(isImage(webp, 'webp'), true);
  assert.equal(isImage(webp, 'png'), false);
});

const ver = (p) => JSON.parse(fs.readFileSync(p, 'utf8')).version;
const noTmp = (root) => fs.readdirSync(root).filter((n) => n.startsWith('.tmp-'));

test('failure while writing temp files leaves nothing behind', () => {
  const root = tmpRoot();
  const pkg = readPackage(zip({}));
  pkg.files.set('no/such-dir.gif', GIF); // writeFileSync fails (missing directory)
  assert.throws(() => writeFigureDir(root, pkg, { reservedIds: reserved }));
  assert.deepEqual(fs.readdirSync(root), []);
});

test('failure while writing keeps the previous version untouched', () => {
  const root = tmpRoot();
  writeFigureDir(root, readPackage(zip({}, fig({ version: '1.0.0' }))), { reservedIds: reserved });
  const pkg = readPackage(zip({}, fig({ version: '2.0.0' })));
  pkg.files.set('no/such-dir.gif', GIF);
  assert.throws(() => writeFigureDir(root, pkg, { reservedIds: reserved }));
  assert.equal(ver(path.join(root, 'demo', 'figure.json')), '1.0.0');
  assert.deepEqual(noTmp(root), []);
  assert.equal(fs.existsSync(path.join(root, '.backup')), false);
});

test('failed final rename restores the previous version and removes temp', (t) => {
  const root = tmpRoot();
  writeFigureDir(root, readPackage(zip({}, fig({ version: '1.0.0' }))), { reservedIds: reserved });
  const pkg = readPackage(zip({}, fig({ version: '2.0.0' })));
  const real = fs.renameSync;
  let calls = 0;
  t.mock.method(fs, 'renameSync', (a, b) => {
    calls++;
    if (calls === 2) throw new Error('boom'); // temp -> final
    return real(a, b);
  });
  assert.throws(() => writeFigureDir(root, pkg, { reservedIds: reserved }), /boom/);
  t.mock.restoreAll();
  assert.equal(ver(path.join(root, 'demo', 'figure.json')), '1.0.0');
  assert.ok(fs.existsSync(path.join(root, 'demo', 'walk.gif')));
  assert.deepEqual(noTmp(root), []);
  assert.equal(fs.existsSync(path.join(root, '.backup', 'demo')), false);
});
