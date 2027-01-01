'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { clampToArea } = require('../desk-geometry.cjs');

const area = { x: 0, y: 0, width: 3440, height: 1392 };
const size = { width: 320, height: 384 };

test('伸出右边和下边的台历推回屏幕内', () => {
  assert.deepEqual(clampToArea({ x: 3135, y: 0, ...size }, area), { x: 3120, y: 0, ...size });
  assert.deepEqual(clampToArea({ x: 100, y: 1300, ...size }, area), { x: 100, y: 1008, ...size });
});

test('已经在屏幕内的位置不变', () => {
  assert.deepEqual(clampToArea({ x: 500, y: 200, ...size }, area), { x: 500, y: 200, ...size });
});

test('左侧副屏（负坐标）也留在那块屏幕内', () => {
  const left = { x: -2560, y: 0, width: 1707, height: 1019 };
  assert.equal(clampToArea({ x: -2600, y: -5, ...size }, left).x, -2560);
  assert.equal(clampToArea({ x: -2600, y: -5, ...size }, left).y, 0);
  assert.equal(clampToArea({ x: -900, y: 10, ...size }, left).x, -1173);
});

test('窗口比屏幕高时靠顶部', () => {
  assert.equal(clampToArea({ x: 0, y: 50, width: 320, height: 900 }, { ...area, height: 600 }).y, 0);
});
