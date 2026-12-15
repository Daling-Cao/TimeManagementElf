// 2D 骨骼 + 网格变形引擎（原型）。纯 JS、不依赖 DOM，以后可以直接搬进渲染进程。
//
// 做法：
//   1. 切块：每个不透明像素归到一个“部件”（头、身体、尾巴、每条腿）。先看部件自带的区域
//      （多边形），落在区域里的归它；其余像素归离它最近的那根骨头所在的部件。
//   2. 网格：每个部件按 cell 像素铺一层方格网，每格拆成两个三角形，只保留有本部件像素的格子。
//   3. 蒙皮：网格顶点绑到最近的骨头，以及它的父骨头 / 子骨头，按距离算权重，所以关节附近是平滑弯折。
//   4. 绘制：按部件的前后顺序画每个变形后的三角形；三角形里的每个像素按重心坐标找回原图位置，
//      用“最近邻”取色（保住像素风），只取属于本部件的像素。
//
// 姿势（pose）：{ root: { x, y, rot, sx, sy }, bones: { <id>: { rot, sx, sy, dx, dy } } }
//   rot 是角度（度，屏幕坐标下顺时针为正），都是相对静止姿势的变化量。
//   x / y / dx / dy 会对齐到整像素。像素画里“不到一个像素”的连续变化（微小缩放、微小转动）
//   会让大片像素来回跳、看起来在抖，所以静止类动作应该用整像素平移，或摆好姿势后停住。

const DEG = Math.PI / 180;

// 2D 仿射矩阵 [a, b, c, d, e, f]：x' = a*x + c*y + e, y' = b*x + d*y + f
const mul = (m, n) => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
const translate = (x, y) => [1, 0, 0, 1, x, y];
const rotate = (a) => [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0];
const scale = (sx, sy) => [sx, 0, 0, sy, 0, 0];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

function segDist(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const len2 = vx * vx + vy * vy || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / len2));
  return Math.hypot(px - ax - t * vx, py - ay - t * vy);
}

/**
 * 清理切块里的碎片：每个部件只保留最大的一块连通区域，其余小碎块（比如耳朵尖上几个被分错的描边像素）
 * 改归它们贴着最多的那个部件。
 */
function cleanIslands(partMap, w, h, partCount) {
  const comp = new Int32Array(w * h).fill(-1);
  const comps = [];
  for (let start = 0; start < w * h; start++) {
    if (partMap[start] < 0 || comp[start] >= 0) continue;
    const label = partMap[start];
    const id = comps.length;
    const pixels = [start];
    comp[start] = id;
    for (let k = 0; k < pixels.length; k++) {
      const p = pixels[k];
      const x = p % w;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) {
        if (q >= 0 && q < w * h && comp[q] < 0 && partMap[q] === label) {
          comp[q] = id;
          pixels.push(q);
        }
      }
    }
    comps.push({ label, pixels });
  }
  const largest = new Array(partCount).fill(-1);
  comps.forEach((c, i) => {
    if (largest[c.label] < 0 || comps[largest[c.label]].pixels.length < c.pixels.length) largest[c.label] = i;
  });
  comps.forEach((c, i) => {
    if (largest[c.label] === i) return;
    const votes = new Map();
    for (const p of c.pixels) {
      const x = p % w;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) {
        if (q >= 0 && q < w * h && partMap[q] >= 0 && partMap[q] !== c.label) votes.set(partMap[q], (votes.get(partMap[q]) || 0) + 1);
      }
    }
    if (!votes.size) return;
    const to = [...votes].sort((a, b) => b[1] - a[1])[0][0];
    for (const p of c.pixels) partMap[p] = to;
  });
}

/** 到“属于第 pi 个部件的像素”的距离（两遍扫描的 8 邻域倒角距离）。 */
function chamfer(partMap, w, h, pi) {
  const INF = 1e9;
  const d = new Float32Array(w * h);
  for (let p = 0; p < w * h; p++) d[p] = partMap[p] === pi ? 0 : INF;
  const D = Math.SQRT2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      let v = d[p];
      if (x > 0) v = Math.min(v, d[p - 1] + 1);
      if (y > 0) {
        v = Math.min(v, d[p - w] + 1);
        if (x > 0) v = Math.min(v, d[p - w - 1] + D);
        if (x < w - 1) v = Math.min(v, d[p - w + 1] + D);
      }
      d[p] = v;
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const p = y * w + x;
      let v = d[p];
      if (x < w - 1) v = Math.min(v, d[p + 1] + 1);
      if (y < h - 1) {
        v = Math.min(v, d[p + w] + 1);
        if (x < w - 1) v = Math.min(v, d[p + w + 1] + D);
        if (x > 0) v = Math.min(v, d[p + w - 1] + D);
      }
      d[p] = v;
    }
  }
  return d;
}

function inPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * @param img  { width, height, data } 静止姿势的原图
 * @param def  { cell, blend, rootPivot:[x,y], parts:[{ id, z, region? }], bones:[{ id, parent, head, tail, part, pixels? }] }
 */
export function buildRig(img, def) {
  const { width, height, data } = img;
  const cell = def.cell || 4;
  const blend = def.blend || 10; // 关节过渡的距离（像素）
  const bones = def.bones.map((b, i) => ({ ...b, index: i }));
  const byId = new Map(bones.map((b) => [b.id, b]));
  for (const b of bones) {
    b.parentBone = b.parent ? byId.get(b.parent) : null;
    if (b.parent && !b.parentBone) throw new Error(`骨头 ${b.id} 的父骨头 ${b.parent} 不存在`);
  }
  for (const b of bones) b.children = bones.filter((c) => c.parentBone === b);
  const pixelBones = bones.filter((b) => b.pixels !== false);
  const parts = [...def.parts].sort((a, b) => a.z - b.z);
  const partIndex = new Map(parts.map((p, i) => [p.id, i]));

  // ---- 1. 切块 ----
  const partMap = new Int16Array(width * height).fill(-1);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      if (data[p * 4 + 3] < 128) continue;
      const cx = x + 0.5;
      const cy = y + 0.5;
      const regionPart = parts.find((pt) => pt.region && inPolygon(cx, cy, pt.region));
      if (regionPart) {
        partMap[p] = partIndex.get(regionPart.id);
        continue;
      }
      let best = null;
      let bestD = Infinity;
      for (const b of pixelBones) {
        if (parts[partIndex.get(b.part)].region) continue; // 有区域的部件只认区域
        const d = segDist(cx, cy, b.head[0], b.head[1], b.tail[0], b.tail[1]);
        if (d < bestD) {
          bestD = d;
          best = b;
        }
      }
      if (best) partMap[p] = partIndex.get(best.part);
    }
  }

  cleanIslands(partMap, width, height, parts.length);

  // ---- 部件之间的距离场和层级 ----
  // 每个部件一张“到本部件最近像素的距离”图（8 邻域倒角距离），用来在部件交界处平滑过渡。
  const distMaps = parts.map((_, pi) => chamfer(partMap, width, height, pi));
  const partDist = (pi, x, y) => {
    const ix = Math.max(0, Math.min(width - 1, Math.round(x)));
    const iy = Math.max(0, Math.min(height - 1, Math.round(y)));
    return distMaps[pi][iy * width + ix];
  };
  // 部件的父部件：本部件里最上层骨头的父骨头所在的部件
  const parentPart = parts.map((part) => {
    const top = bones.find((b) => b.part === part.id && b.parentBone && b.parentBone.part !== part.id);
    return top ? partIndex.get(top.parentBone.part) : -1;
  });
  const neighbors = parts.map((_, pi) => {
    const set = new Set([pi]);
    if (parentPart[pi] >= 0) set.add(parentPart[pi]);
    parentPart.forEach((pp, ci) => pp === pi && set.add(ci));
    return [...set];
  });

  /** 一个位置在某部件内的骨头权重：最近的骨头为主，同部件里相邻的骨头（尾巴各节、腿和脚掌）平滑过渡。 */
  function boneWeightsInPart(pi, x, y) {
    const pb = pixelBones.filter((b) => b.part === parts[pi].id);
    const ds = pb.map((b) => segDist(x, y, b.head[0], b.head[1], b.tail[0], b.tail[1]));
    const dmin = Math.min(...ds);
    const ws = pb.map((b, i) => [b.index, Math.exp(-((ds[i] - dmin) ** 2) / (2 * blend * blend))]);
    const sum = ws.reduce((s, [, w]) => s + w, 0);
    return ws.filter(([, w]) => w / sum > 1e-3).map(([i, w]) => [i, w / sum]);
  }

  /**
   * 一个位置的蒙皮权重，只由位置决定（所以相邻部件共用的顶点两边算出来一样，不会裂缝）：
   * 先找离这里最近的部件，再在它和它的父 / 子部件之间按距离混合。
   */
  const sigma = def.partBlend || 6; // 部件交界的过渡宽度（像素）
  function weightsAt(x, y) {
    let owner = 0;
    let od = Infinity;
    for (let qi = 0; qi < parts.length; qi++) {
      const d = partDist(qi, x, y);
      if (d < od) {
        od = d;
        owner = qi;
      }
    }
    const acc = new Map();
    let total = 0;
    for (const qi of neighbors[owner]) {
      const d = partDist(qi, x, y) - od;
      const g = Math.exp(-(d * d) / (2 * sigma * sigma));
      if (g < 1e-3) continue;
      for (const [bi, w] of boneWeightsInPart(qi, x, y)) {
        acc.set(bi, (acc.get(bi) || 0) + g * w);
        total += g * w;
      }
    }
    return [...acc].map(([i, w]) => [i, w / total]);
  }

  // 每个部件除了自己的像素，还往相邻部件里多画 extend 像素，盖住关节处可能露出的细缝
  const extend = def.extend ?? 2;
  const samples = (pi, p) => partMap[p] === pi || (partMap[p] >= 0 && neighbors[pi].includes(partMap[p]) && distMaps[pi][p] <= extend);

  // ---- 2 + 3. 每个部件的网格和蒙皮权重 ----
  const gw = Math.ceil(width / cell) + 1;
  const meshes = parts.map((part, pi) => {
    const cells = [];
    for (let gy = 0; gy * cell < height; gy++) {
      for (let gx = 0; gx * cell < width; gx++) {
        let has = false;
        for (let y = gy * cell; y < Math.min(height, (gy + 1) * cell) && !has; y++) {
          for (let x = gx * cell; x < Math.min(width, (gx + 1) * cell); x++) {
            if (samples(pi, y * width + x)) {
              has = true;
              break;
            }
          }
        }
        if (has) cells.push([gx, gy]);
      }
    }
    const vertexIndex = new Map();
    const verts = [];
    const vid = (gx, gy) => {
      const key = gy * gw + gx;
      if (!vertexIndex.has(key)) {
        vertexIndex.set(key, verts.length);
        verts.push({ x: gx * cell, y: gy * cell });
      }
      return vertexIndex.get(key);
    };
    const tris = [];
    for (const [gx, gy] of cells) {
      const a = vid(gx, gy);
      const b = vid(gx + 1, gy);
      const c = vid(gx + 1, gy + 1);
      const d = vid(gx, gy + 1);
      tris.push([a, b, c], [a, c, d]);
    }
    for (const v of verts) v.weights = weightsAt(v.x, v.y);
    return { part, index: pi, verts, tris };
  });

  // ---- 4. 按姿势绘制 ----
  // 平移都对齐到整像素：整像素平移等于把像素原样搬过去，像素画不会闪
  const snap = (v) => Math.round(v || 0);

  function boneMatrices(pose = {}) {
    const r = pose.root || {};
    const [px, py] = def.rootPivot || [width / 2, height];
    const rootM = mul(
      translate(px + snap(r.x), py + snap(r.y)),
      mul(rotate((r.rot || 0) * DEG), mul(scale(r.sx ?? 1, r.sy ?? 1), translate(-px, -py))),
    );
    const mats = new Array(bones.length);
    const solve = (b) => {
      if (mats[b.index]) return mats[b.index];
      const p = (pose.bones && pose.bones[b.id]) || {};
      const [hx, hy] = b.head;
      const dir = Math.atan2(b.tail[1] - hy, b.tail[0] - hx);
      // 在骨头自己的方向上缩放（sx 沿骨头拉长，sy 横向变粗）
      const local = mul(
        translate(hx + snap(p.dx), hy + snap(p.dy)),
        mul(rotate((p.rot || 0) * DEG), mul(rotate(dir), mul(scale(p.sx ?? 1, p.sy ?? 1), mul(rotate(-dir), translate(-hx, -hy))))),
      );
      const parent = b.parentBone ? solve(b.parentBone) : rootM;
      mats[b.index] = mul(parent, local);
      return mats[b.index];
    };
    bones.forEach(solve);
    return mats;
  }

  function render(pose, out) {
    const target = out || { width, height, data: new Uint8ClampedArray(width * height * 4) };
    target.data.fill(0);
    const mats = boneMatrices(pose);
    for (const mesh of meshes) {
      const posed = mesh.verts.map((v) => {
        let x = 0;
        let y = 0;
        for (const [bi, w] of v.weights) {
          const [tx, ty] = apply(mats[bi], v.x, v.y);
          x += tx * w;
          y += ty * w;
        }
        return [x, y];
      });
      for (const [i0, i1, i2] of mesh.tris) {
        drawTriangle(target, posed[i0], posed[i1], posed[i2], mesh.verts[i0], mesh.verts[i1], mesh.verts[i2], mesh.index);
      }
    }
    return target;
  }

  function drawTriangle(target, p0, p1, p2, r0, r1, r2, pi) {
    const minX = Math.max(0, Math.floor(Math.min(p0[0], p1[0], p2[0])));
    const maxX = Math.min(target.width - 1, Math.ceil(Math.max(p0[0], p1[0], p2[0])));
    const minY = Math.max(0, Math.floor(Math.min(p0[1], p1[1], p2[1])));
    const maxY = Math.min(target.height - 1, Math.ceil(Math.max(p0[1], p1[1], p2[1])));
    const den = (p1[1] - p2[1]) * (p0[0] - p2[0]) + (p2[0] - p1[0]) * (p0[1] - p2[1]);
    if (Math.abs(den) < 1e-9) return;
    const eps = -1e-4;
    for (let y = minY; y <= maxY; y++) {
      const cy = y + 0.5;
      for (let x = minX; x <= maxX; x++) {
        const cx = x + 0.5;
        const l0 = ((p1[1] - p2[1]) * (cx - p2[0]) + (p2[0] - p1[0]) * (cy - p2[1])) / den;
        const l1 = ((p2[1] - p0[1]) * (cx - p2[0]) + (p0[0] - p2[0]) * (cy - p2[1])) / den;
        const l2 = 1 - l0 - l1;
        if (l0 < eps || l1 < eps || l2 < eps) continue;
        const sx = Math.floor(l0 * r0.x + l1 * r1.x + l2 * r2.x);
        const sy = Math.floor(l0 * r0.y + l1 * r1.y + l2 * r2.y);
        if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;
        const sp = sy * width + sx;
        if (!samples(pi, sp)) continue;
        target.data.set(data.subarray(sp * 4, sp * 4 + 4), (y * target.width + x) * 4);
      }
    }
  }

  /** 调试用：每个部件染一种颜色，看切块对不对。 */
  function partsPreview() {
    const colors = [[239, 68, 68], [59, 130, 246], [16, 185, 129], [245, 158, 11], [139, 92, 246], [236, 72, 153], [20, 184, 166], [107, 114, 128]];
    const outImg = { width, height, data: new Uint8ClampedArray(width * height * 4) };
    for (let p = 0; p < width * height; p++) {
      if (partMap[p] < 0) continue;
      const c = colors[partMap[p] % colors.length];
      const k = data[p * 4] / 255;
      outImg.data.set([c[0] * (0.4 + 0.6 * k), c[1] * (0.4 + 0.6 * k), c[2] * (0.4 + 0.6 * k), 255], p * 4);
    }
    return outImg;
  }

  return { render, partsPreview, parts: parts.map((p) => p.id), width, height };
}
