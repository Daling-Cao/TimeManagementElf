const test = require('node:test');
const assert = require('node:assert/strict');
const { grabFor, dragBounds } = require('../pet-drag.cjs');

test('the cat stays under the cursor at the same grab point', () => {
  const bounds = { x: 100, y: 200, width: 160, height: 145 };
  const grab = grabFor(bounds, { x: 0, y: 0 }, { x: 190, y: 260 });
  // 光标不动：窗口不动
  assert.deepEqual(dragBounds({ x: 190, y: 260 }, grab), bounds);
  // 光标移多少，窗口就移多少，不会累积偏差
  let b;
  for (let i = 1; i <= 500; i++) b = dragBounds({ x: 190 - i, y: 260 + i / 2 }, grab);
  assert.deepEqual(b, { x: -400, y: 450, width: 160, height: 145 });
});

test('a cat shifted inside its window keeps its grab point when the shift is dropped', () => {
  // 贴在屏幕右下角：窗口被收进屏幕，猫在窗口里往右下平移了 (30, 20)
  const bounds = { x: 1000, y: 600, width: 160, height: 145 };
  const offset = { x: 30, y: 20 };
  const catCenter = { x: 1000 + 80 + 30, y: 600 + 72.5 + 20 };
  const cursor = { x: catCenter.x - 10, y: catCenter.y + 5 };
  const grab = grabFor(bounds, offset, cursor);
  const b = dragBounds(cursor, grab);
  // 拖动时猫在窗口正中，正中仍然是按下时的猫中心
  assert.equal(b.x + b.width / 2, Math.round(catCenter.x - 80) + 80);
  assert.equal(b.y + b.height / 2, Math.round(catCenter.y - 72.5) + 72.5);
});

test('the window keeps the size it had when the drag started', () => {
  const grab = grabFor({ x: 0, y: 0, width: 160, height: 145 }, { x: 0, y: 0 }, { x: 80, y: 70 });
  assert.deepEqual(dragBounds({ x: -2000, y: 300 }, grab), { x: -2080, y: 230, width: 160, height: 145 });
});
