'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { unzip, zip } = require('../zip.cjs');

const LIM = { maxFileBytes: 1000, maxTotalBytes: 5000, maxFiles: 10 };
const enc = (s) => new Uint8Array(Buffer.from(s));

test('round-trips', () => {
  const m = new Map([['a.txt', enc('hello'.repeat(20))], ['走路.gif', enc('GIF89a')], ['empty.png', new Uint8Array(0)]]);
  const out = unzip(zip(m), LIM);
  assert.deepEqual([...out.keys()], [...m.keys()]);
  for (const [k, v] of m) assert.deepEqual(out.get(k), v);
});

test('reads a zip made by python zipfile', () => {
  const buf = new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures', 'python-deflate.zip')));
  const out = unzip(buf, LIM);
  assert.equal(Buffer.from(out.get('hello.txt')).toString(), 'hello hello hello hello\n'.repeat(5));
  assert.equal(out.get('走路.gif').length, 56);
});

test('reads stored entries and returns directory entries', () => {
  const buf = new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures', 'python-deflate.zip')));
  assert.ok(unzip(buf, LIM).size === 2);
  const m = new Map([['dir/', new Uint8Array(0)]]);
  assert.ok(unzip(zip(m), LIM).has('dir/'));
});

test('rejects CRC mismatch', () => {
  const buf = zip(new Map([['a.txt', enc('x'.repeat(100))]]));
  const bad = Uint8Array.from(buf);
  const cen = Buffer.from(bad).lastIndexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  bad[cen + 16] ^= 0xff;
  assert.throws(() => unzip(bad, LIM), /校验/);
});

test('rejects oversize declared entry without inflating', (t) => {
  const buf = zip(new Map([['a.txt', enc('x'.repeat(2000))]]));
  const inflate = t.mock.method(zlib, 'inflateRawSync');
  assert.throws(() => unzip(buf, LIM), /太大/);
  assert.equal(inflate.mock.callCount(), 0);
});

test('rejects lying sizes (bomb)', () => {
  const buf = zip(new Map([['a.txt', enc('x'.repeat(900))]]));
  const bad = Uint8Array.from(buf);
  const cen = Buffer.from(bad).lastIndexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  const dv = new DataView(bad.buffer);
  dv.setUint32(cen + 24, 10, true);
  assert.throws(() => unzip(bad, LIM));
});

test('rejects too many files', () => {
  const m = new Map();
  for (let i = 0; i < 11; i++) m.set(`f${i}.txt`, enc('x'));
  assert.throws(() => unzip(zip(m), LIM), /太多/);
});

test('rejects garbage and truncated input', () => {
  assert.throws(() => unzip(enc('this is not a zip file at all, really'), LIM), /zip/);
  assert.throws(() => unzip(new Uint8Array(5), LIM));
  const buf = zip(new Map([['a.txt', enc('hello')]]));
  assert.throws(() => unzip(buf.subarray(0, buf.length - 10), LIM));
});

test('rejects encrypted entries', () => {
  const bad = Uint8Array.from(zip(new Map([['a.txt', enc('hello')]])));
  const cen = Buffer.from(bad).lastIndexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  bad[cen + 8] |= 1;
  assert.throws(() => unzip(bad, LIM), /加密/);
});
