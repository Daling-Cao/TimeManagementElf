// 「看得见才能吸附」的几何判断（纯函数，不依赖 Electron，可直接 node --test）。
//
// 一个窗口能不能「挡住别人」和能不能「让猫趴上去」是两回事：最大化 / 全屏的窗口
// 边缘就是屏幕边缘，不单独当作表面，但它照样把后面的窗口全部盖住。

/** 铺到工作区这个比例以上的窗口，边缘按屏幕边缘处理。 */
const FULL_RATIO = 0.92;
/** 落在前面窗口边框几像素内不算被挡（并排、对齐的窗口不互相遮挡）。 */
const EDGE_PAD = 3;

function isPerchable(w, workArea) {
  if (w.maximized) return false;
  return w.w < workArea.width * FULL_RATIO || w.h < workArea.height * FULL_RATIO;
}

function inside(p, r, pad) {
  return p.x > r.x + pad && p.x < r.x + r.w - pad && p.y > r.y + pad && p.y < r.y + r.h - pad;
}

/**
 * 点 p 是否被层级在 z 之上的窗口盖住。
 * @param {{ z: number, rect: { x, y, w, h } }[]} occluders 所有可见窗口，z 越小越靠前
 */
function isCovered(occluders, z, p) {
  return occluders.some((o) => o.z < z && inside(p, o.rect, EDGE_PAD));
}

/**
 * 沿一条水平 / 垂直的边找离 want 最近的可站位置。最近点被挡住时，
 * 露出来的那一段仍然可以用：候选点再加上每个遮挡窗口在这条边上的两个端点。
 * @returns {number | null} 沿边的距离 t
 */
function nearestOnEdge(edge, want, margin, occluders, isValid) {
  const { ax, ay, bx, by, len } = edge;
  if (!(len > 0)) return null;
  const lo = Math.min(margin, len / 2);
  const hi = len - lo;
  const clampT = (t) => Math.min(hi, Math.max(lo, t));
  const ux = (bx - ax) / len;
  const uy = (by - ay) / len;
  const candidates = [clampT(want)];
  for (const { rect } of occluders) {
    const corners = [
      [rect.x, rect.y],
      [rect.x + rect.w, rect.y + rect.h],
    ];
    for (const [x, y] of corners) {
      const t = (x - ax) * ux + (y - ay) * uy;
      candidates.push(clampT(t - 1), clampT(t + 1));
    }
  }
  candidates.sort((a, b) => Math.abs(a - want) - Math.abs(b - want));
  const found = candidates.find((t) => isValid({ x: ax + ux * t, y: ay + uy * t }));
  return found === undefined ? null : found;
}

module.exports = { isPerchable, isCovered, nearestOnEdge };
