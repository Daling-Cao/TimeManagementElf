'use strict';
// 台历窗口的位置计算（纯函数，不依赖 Electron，方便测试）。

/** 把窗口整个放进屏幕可用区域：伸出去的部分推回来；比屏幕还大时靠左上角。 */
function clampToArea(bounds, area) {
  const fit = (pos, size, start, length) => Math.max(start, Math.min(pos, start + length - size));
  return {
    ...bounds,
    x: fit(bounds.x, bounds.width, area.x, area.width),
    y: fit(bounds.y, bounds.height, area.y, area.height),
  };
}

module.exports = { clampToArea };
