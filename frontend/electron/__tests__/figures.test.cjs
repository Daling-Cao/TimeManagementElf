'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { zip: zipMap } = require('../zip.cjs');
const figures = require('../figures.cjs');

const GIF = Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0, 0, 0x3b]);
const strToU8 = (t) => new Uint8Array(Buffer.from(t));

function fig(over = {}) {
  return {
    schemaVersion: 1,
    id: 'demo',
    name: 'Demo',
    version: '1.0.0',
    actions: { walk: { name: 'walk', files: { l: 'walk.gif' } } },
    ...over,
  };
}
function pkg(figure = fig()) {
  return zipMap(new Map([['figure.json', strToU8(JSON.stringify(figure))], ['walk.gif', GIF]]));
}
function tmp(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}
function builtinDir() {
  const dir = tmp('figbuiltin-');
  fs.mkdirSync(path.join(dir, 'xiaobai'));
  fs.writeFileSync(path.join(dir, 'xiaobai', 'figure.json'), JSON.stringify(fig({ id: 'xiaobai', name: '小白猫' })));
  fs.writeFileSync(path.join(dir, 'xiaobai', 'walk.gif'), GIF);
  return dir;
}

let events = [];
function setup() {
  events = [];
  const root = tmp('figroot-');
  figures.init({ builtinDir: builtinDir(), root, onChange: (e) => events.push(e), watch: false });
  return root;
}
test.afterEach(() => figures.close());

test('lists builtin first and resolves missing to xiaobai', () => {
  setup();
  figures.installZip(pkg(fig({ id: 'aaa', name: 'A' })));
  const list = figures.list();
  assert.deepEqual(list.map((f) => f.id), ['xiaobai', 'aaa']);
  assert.equal(list[0].builtin, true);
  assert.equal(list[0].baseUrl, './figures/xiaobai/');
  assert.equal(list[1].builtin, false);
  assert.equal(list[1].baseUrl, 'elf-figure://figures/aaa/');
  assert.equal(figures.resolveId('aaa'), 'aaa');
  assert.equal(figures.resolveId('nope'), 'xiaobai');
  assert.equal(figures.get('nope'), null);
});

test('edits are blocked on builtin', () => {
  setup();
  const msg = { message: '内置角色是只读的，请先复制一份' };
  assert.throws(() => figures.update('xiaobai', { name: 'x' }), msg);
  assert.throws(() => figures.setActionFile('xiaobai', 'walk', 'l', GIF, 'gif'), msg);
  assert.throws(() => figures.clearActionFile('xiaobai', 'walk', 'l'), msg);
  assert.throws(() => figures.setFoodIcon('xiaobai', 'x', GIF, 'gif'), msg);
  assert.throws(() => figures.remove('xiaobai'), msg);
});

test('importing a builtin id is renamed', () => {
  setup();
  const info = figures.installZip(pkg(fig({ id: 'xiaobai' })));
  assert.equal(info.id, 'xiaobai-2');
  assert.equal(figures.get('xiaobai').builtin, true);
});

test('update writes .local-edits; reinstall keeps a -mine copy', () => {
  const root = setup();
  figures.installZip(pkg());
  const info = figures.update('demo', { size: 999 });
  assert.equal(info.figure.size, 400);
  assert.ok(fs.existsSync(path.join(root, 'figures', 'demo', '.local-edits')));
  figures.installZip(pkg(fig({ name: 'Demo', version: '1.1.0' })));
  const ids = figures.list().map((f) => f.id);
  assert.ok(ids.includes('demo'));
  assert.ok(ids.includes('demo-mine'));
  assert.equal(figures.get('demo').figure.version, '1.1.0');
  assert.equal(figures.get('demo-mine').name, 'Demo（我的修改）');
  assert.ok(!fs.existsSync(path.join(root, 'figures', 'demo', '.local-edits')));
});

test('second edit+reinstall keeps both -mine copies', () => {
  setup();
  figures.installZip(pkg());
  figures.update('demo', { size: 111 });
  figures.installZip(pkg(fig({ version: '1.1.0' })));
  figures.update('demo-mine', { size: 122 });
  figures.update('demo', { size: 133 });
  figures.installZip(pkg(fig({ version: '1.2.0' })));
  assert.equal(figures.get('demo-mine').figure.size, 122);
  assert.equal(figures.get('demo-mine-2').figure.size, 133);
  assert.equal(figures.get('demo-mine-2').name, 'Demo（我的修改）');
  assert.equal(figures.get('demo').figure.version, '1.2.0');
});

test('-mine id respects the 40-char limit', () => {
  setup();
  const long = 'a'.repeat(40);
  figures.installZip(pkg(fig({ id: long })));
  figures.update(long, { size: 111 });
  figures.installZip(pkg(fig({ id: long })));
  figures.update(long, { size: 122 });
  figures.installZip(pkg(fig({ id: long })));
  const ids = figures.list().map((f) => f.id).filter((i) => i !== long && i !== 'xiaobai').sort();
  assert.deepEqual(ids, [`${'a'.repeat(33)}-mine-2`, `${'a'.repeat(35)}-mine`]);
});

test('setActionFile / clearActionFile / setFoodIcon', () => {
  const root = setup();
  figures.installZip(pkg(fig({ foods: [{ id: 'fish', name: '鱼' }] })));
  let info = figures.setActionFile('demo', 'jump', 'r', GIF, 'gif');
  const file = info.figure.actions.jump.files.r;
  assert.ok(fs.existsSync(path.join(root, 'figures', 'demo', file)));
  assert.ok(fs.existsSync(path.join(root, 'figures', 'demo', '.local-edits')));
  assert.throws(() => figures.setActionFile('demo', 'jump', 'l', strToU8('MZ...'), 'gif'));
  info = figures.clearActionFile('demo', 'jump', 'r');
  assert.equal(info.figure.actions.jump.files.r, undefined);
  assert.ok(!fs.existsSync(path.join(root, 'figures', 'demo', file)));
  info = figures.setFoodIcon('demo', 'fish', GIF, 'gif');
  assert.ok(info.figure.foods[0].icon);
});

test('create copies a figure under a new id', () => {
  setup();
  const info = figures.create({ copyFrom: 'xiaobai', name: '我的猫' });
  assert.match(info.id, /^my-[a-z0-9]+$/);
  assert.equal(info.name, '我的猫');
  assert.equal(info.builtin, false);
  assert.ok(info.figure.actions.walk.files.l);
  const zip = figures.exportZip(info.id);
  assert.ok(zip.length > 0);
});

test('onlyIfNewer skips same version', () => {
  setup();
  figures.installZip(pkg());
  assert.equal(figures.installZip(pkg(), { onlyIfNewer: true }), null);
  assert.equal(figures.installZip(pkg(fig({ version: '0.9.0' })), { onlyIfNewer: true }), null);
  assert.equal(figures.installZip(pkg(fig({ version: '1.0.10' })), { onlyIfNewer: true }).figure.version, '1.0.10');
});

test('processInbox installs zip, deletes it; bad zip renamed .zip.failed', async () => {
  const root = setup();
  const inbox = path.join(root, 'figures', 'inbox');
  fs.writeFileSync(path.join(inbox, 'good.zip'), pkg());
  fs.writeFileSync(path.join(inbox, 'bad.zip'), strToU8('not a zip'));
  await figures.processInbox();
  assert.ok(figures.get('demo'));
  assert.deepEqual(fs.readdirSync(inbox).sort(), ['bad.zip.failed']);
  assert.ok(events.some((e) => e.type === 'installed' && e.id === 'demo'));
  assert.ok(events.some((e) => e.type === 'error'));
});

test('invalid external figure.json keeps last valid', () => {
  const root = setup();
  figures.installZip(pkg());
  events = [];
  fs.writeFileSync(path.join(root, 'figures', 'demo', 'figure.json'), '{');
  figures.reload('demo');
  assert.equal(figures.get('demo').figure.name, 'Demo');
  assert.ok(events.some((e) => e.type === 'error' && e.id === 'demo'));
});

test('valid external figure.json edit is reloaded', () => {
  const root = setup();
  figures.installZip(pkg());
  events = [];
  fs.writeFileSync(path.join(root, 'figures', 'demo', 'figure.json'), JSON.stringify(fig({ name: 'Neu' })));
  figures.reload('demo');
  assert.equal(figures.get('demo').figure.name, 'Neu');
  assert.ok(events.some((e) => e.type === 'changed' && e.id === 'demo'));
});

test('setRoot switches figures and inbox', async () => {
  setup();
  figures.installZip(pkg());
  const root2 = tmp('figroot2-');
  figures.setRoot(root2);
  assert.equal(figures.get('demo'), null);
  assert.equal(figures.folder(), path.join(root2, 'figures'));
  fs.writeFileSync(path.join(root2, 'figures', 'inbox', 'x.zip'), pkg(fig({ id: 'other' })));
  await figures.processInbox();
  assert.ok(figures.get('other'));
  assert.ok(fs.existsSync(path.join(root2, 'figures', 'other', 'figure.json')));
});

test('remove active falls back', () => {
  setup();
  figures.installZip(pkg());
  assert.equal(figures.resolveId('demo'), 'demo');
  figures.remove('demo');
  assert.equal(figures.resolveId('demo'), 'xiaobai');
});

test('watcher picks up a zip dropped into the inbox', async () => {
  const root = tmp('figroot-');
  figures.init({ builtinDir: builtinDir(), root });
  fs.writeFileSync(path.join(root, 'figures', 'inbox', 'w.zip'), pkg(fig({ id: 'watched' })));
  for (let i = 0; i < 50 && !figures.get('watched'); i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(figures.get('watched'));
  // 监听中也能整体替换角色目录（Windows 上被监听的目录无法改名）
  assert.equal(figures.installZip(pkg(fig({ id: 'watched', version: '2.0.0' }))).version, '2.0.0');
  // 外部修改 figure.json 会被自动重新加载
  fs.writeFileSync(path.join(root, 'figures', 'watched', 'figure.json'), JSON.stringify(fig({ id: 'watched', name: 'Auto' })));
  for (let i = 0; i < 50 && figures.get('watched').name !== 'Auto'; i++) await new Promise((r) => setTimeout(r, 100));
  assert.equal(figures.get('watched').name, 'Auto');
});

test('protocol serves only valid user figure files', async () => {
  const root = tmp('figroot-');
  let handler = null;
  const protocol = { handle: (scheme, fn) => { assert.equal(scheme, 'elf-figure'); handler = fn; } };
  const net = { fetch: async (url) => ({ status: 200, url }) };
  figures.init({ builtinDir: builtinDir(), root, protocol, net, watch: false });
  figures.installZip(pkg());
  const ok = await handler({ url: 'elf-figure://figures/demo/walk.gif' });
  assert.equal(ok.status, 200);
  for (const url of ['elf-figure://figures/demo/figure.json', 'elf-figure://figures/demo/..%2F..%2Fx.gif', 'elf-figure://other/demo/walk.gif', 'elf-figure://figures/demo/nope.gif']) {
    assert.equal((await handler({ url })).status, 404, url);
  }
});

test('file names with spaces / upper-case extensions install and are served', async () => {
  const root = tmp('figroot-');
  let handler = null;
  const protocol = { handle: (_scheme, fn) => { handler = fn; } };
  const net = { fetch: async (url) => ({ status: 200, url }) };
  figures.init({ builtinDir: builtinDir(), root, protocol, net, watch: false });
  const figure = fig({
    id: 'spaced',
    actions: { idle: { name: 'idle', files: { l: 'idle cat.gif' } }, walk: { name: 'walk', files: { l: 'Walk.GIF' } } },
  });
  const buf = zipMap(new Map([['figure.json', strToU8(JSON.stringify(figure))], ['idle cat.gif', GIF], ['Walk.GIF', GIF]]));
  const info = figures.installZip(buf);
  assert.equal(info.figure.actions.idle.files.l, 'idle cat.gif');
  assert.equal(info.figure.actions.walk.files.l, 'Walk.GIF');
  for (const name of ['idle cat.gif', 'Walk.GIF']) {
    const res = await handler({ url: info.baseUrl + encodeURIComponent(name) });
    assert.equal(res.status, 200, name);
    assert.ok(decodeURIComponent(res.url).endsWith(`/spaced/${name}`), res.url);
  }
});

test('one shared file-name rule for packages, store and protocol', () => {
  const schema = require('../figure-schema.cjs');
  const re = schema.IMAGE_FILE_RE;
  assert.ok(re instanceof RegExp);
  for (const ok of ['a.gif', 'idle cat.gif', 'Walk.GIF', 'x_y-z.1.webp', `${'a'.repeat(100)}.png`]) assert.ok(schema.isImageFileName(ok), ok);
  for (const bad of ['a.exe', '../a.gif', 'a/b.gif', '.gif', 'figure.json', `${'a'.repeat(101)}.png`, 'a..b.gif']) {
    assert.ok(!schema.isImageFileName(bad), bad);
  }
});

test('inbox: zip over the 200 MB cap is not read, marked .zip.failed with an error event', async () => {
  const root = setup();
  const { MAX_ZIP_BYTES } = require('../figure-schema.cjs');
  assert.equal(MAX_ZIP_BYTES, 200 * 1024 * 1024);
  const inbox = path.join(root, 'figures', 'inbox');
  const big = path.join(inbox, 'big.zip');
  fs.writeFileSync(big, pkg(fig({ id: 'bigone' })));
  const realStat = fs.promises.stat;
  const realRead = fs.promises.readFile;
  let readBig = false;
  fs.promises.stat = async (p, ...rest) => {
    const s = await realStat(p, ...rest);
    return p === big ? Object.assign(Object.create(Object.getPrototypeOf(s)), s, { size: MAX_ZIP_BYTES + 1 }) : s;
  };
  fs.promises.readFile = async (p, ...rest) => {
    if (p === big) readBig = true;
    return realRead(p, ...rest);
  };
  try {
    await figures.processInbox();
  } finally {
    fs.promises.stat = realStat;
    fs.promises.readFile = realRead;
  }
  assert.equal(readBig, false);
  assert.equal(figures.get('bigone'), null);
  assert.deepEqual(fs.readdirSync(inbox), ['big.zip.failed']);
  assert.ok(events.some((e) => e.type === 'error' && /200 MB/.test(e.message)), JSON.stringify(events));
});

test('setFoodIcon drops builtinArt only when the icon was saved', () => {
  setup();
  figures.installZip(pkg(fig({ foods: [{ id: 'treat', name: '猫条', builtinArt: 'treat' }] })));
  assert.equal(figures.get('demo').figure.foods[0].builtinArt, 'treat');
  assert.throws(() => figures.setFoodIcon('demo', 'treat', strToU8('MZ...'), 'gif'));
  assert.equal(figures.get('demo').figure.foods[0].builtinArt, 'treat', 'kept after a failed upload');
  const info = figures.setFoodIcon('demo', 'treat', GIF, 'gif');
  assert.ok(info.figure.foods[0].icon);
  assert.equal(info.figure.foods[0].builtinArt, undefined);
});
