const test = require('node:test');
const assert = require('node:assert/strict');
const { isPerchable, isCovered, nearestOnEdge } = require('../pet-visibility.cjs');

const workArea = { x: 0, y: 0, width: 1920, height: 1040 };
const full = { x: 0, y: 0, w: 1920, h: 1040 };
/** 后面一个普通窗口的顶边 */
const topEdge = { ax: 200, ay: 300, bx: 1000, by: 300, len: 800 };

test('maximised / screen-filling windows are not perch surfaces', () => {
  assert.equal(isPerchable({ ...full, maximized: true }, workArea), false);
  assert.equal(isPerchable({ ...full, maximized: false }, workArea), false); // F11 全屏
  // 别的（更大的）显示器上最大化的窗口
  assert.equal(isPerchable({ x: 1920, y: 0, w: 1200, h: 700, maximized: true }, workArea), false);
  assert.equal(isPerchable({ x: 100, y: 100, w: 800, h: 600, maximized: false }, workArea), true);
});

test('a full-screen window in front hides every edge behind it', () => {
  const occluders = [{ z: 0, rect: full }];
  assert.equal(isCovered(occluders, 1, { x: 600, y: 300 }), true);
  assert.equal(nearestOnEdge(topEdge, 400, 14, occluders, (p) => !isCovered(occluders, 1, p)), null);
});

test('windows behind or level with a surface do not cover it', () => {
  assert.equal(isCovered([{ z: 1, rect: full }], 1, { x: 600, y: 300 }), false);
  assert.equal(isCovered([{ z: 2, rect: full }], 1, { x: 600, y: 300 }), false);
});

test('a partly covered edge still offers its nearest visible part', () => {
  const occluders = [{ z: 0, rect: { x: 400, y: 100, w: 300, h: 500 } }]; // 盖住 x 400–700
  const visible = (p) => !isCovered(occluders, 1, p);
  const t = nearestOnEdge(topEdge, 420, 14, occluders, visible); // 想落在 x=620，被盖住
  const x = topEdge.ax + t;
  assert.ok(visible({ x, y: 300 }));
  assert.ok(x > 690 && x < 710, `expected just past the right side of the cover, got ${x}`);
});

test('vertical edges work the same way', () => {
  const left = { ax: 200, ay: 900, bx: 200, by: 300, len: 600 }; // 自下而上
  const occluders = [{ z: 0, rect: { x: 0, y: 600, w: 500, h: 400 } }]; // 盖住下半段
  const t = nearestOnEdge(left, 0, 14, occluders, (p) => !isCovered(occluders, 1, p));
  const y = left.ay - t;
  assert.ok(y > 590 && y <= 604, `expected just above the cover, got ${y}`);
});
