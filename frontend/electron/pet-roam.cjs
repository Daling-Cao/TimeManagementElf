// 小猫的「自由活动」引擎（主进程）。
//
// 三种模式：
//   surface  小猫贴在某个「表面」的边缘上走：屏幕工作区的四条边（地面/墙/天花板），
//            或其他程序窗口的四条边（窗口顶上、侧面、底下）。沿边走到角落会绕过去，
//            窗口被拖动时小猫跟着走，窗口被关/最小化/挡住时会跳去别的地方。
//   jump     从一个表面跳到另一个表面（抛物线）。
//   free     逗猫模式：脱离表面，在屏幕上自由追着玩具跑，偶尔扑一下。
//
// 渲染进程只负责画：这里每次状态变化发 { type: 'motion', rot, flip, ... }，
// rot = 小猫身体旋转角（贴墙时侧着，贴天花板时倒挂），flip = 是否朝右。
const { screen } = require('electron');
const tracker = require('./win-tracker.cjs');
const toy = require('./tease-toy.cjs');
const log = require('./logger.cjs');
const { grabFor, dragBounds } = require('./pet-drag.cjs');
const { isPerchable, isCovered, nearestOnEdge } = require('./pet-visibility.cjs');

const NORMALS = { 0: [0, -1], 90: [1, 0], 180: [0, 1], 270: [-1, 0] };
const WALK_SPEED = 70; // px/s

// 活动频率：大部分时间在原地休息（坐 / 舔毛 / 伸懒腰 / 睡），偶尔才走一小段。
//   pause = 每次休息多久，walk = 每次走多久，jump = 走完后换到别的窗口的概率，hop = 走路时忽然跳一下的间隔
const LEVELS = {
  calm: { pause: [60000, 180000], walk: [3000, 6000], jump: 0.1, hop: [60000, 120000] },
  normal: { pause: [25000, 70000], walk: [4000, 8000], jump: 0.2, hop: [30000, 70000] },
  lively: { pause: [2000, 6000], walk: [4000, 10000], jump: 0.4, hop: [7000, 16000] },
};
const cfg = () => LEVELS[E.level] || LEVELS.normal;

const E = {
  win: null,
  send: () => {},
  loadToyPage: () => {},
  roam: false,
  level: 'normal',
  interactive: null, // 小猫窗口当前是否接收鼠标
  hitTimer: null,
  fidgetAt: 0,
  focus: false,
  dragging: false,
  grab: null, // 拖拽时光标相对猫中心的位置 + 窗口大小（见 pet-drag.cjs）
  tease: false,
  holdUntil: 0,
  catSize: 150,
  mode: 'surface', // surface | jump | free | commute
  cx: 0,
  cy: 0,
  w: 240,
  h: 240,
  surf: null, // { id, edge, t }
  dir: 1, // +1 沿边“向前”，-1 向后
  flip: false,
  pauseUntil: 0,
  walkUntil: 0,
  rot: 0,
  jump: null,
  hop: null, // 走着走着忽然跳起来：{ stage: pre|air|post, t }
  commute: null, // 上班途中：{ onArrive, jump, speed }（见 goToWork）
  nextHopAt: Date.now() + 40000,
  fidget: '', // 停下时的小动作
  free: null,
  surfs: [],
  occluders: [], // 所有可见窗口（含最大化的），用来判断边缘是否看得见
  surfMap: new Map(),
  smoothed: new Map(),
  timer: null,
  last: 0,
  lastView: '',
  lastPlace: { x: NaN, y: NaN },
  offset: { x: 0, y: 0 }, // 猫中心 − 窗口中心（见 place()）
};

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// ---------- 几何 ----------
function edgesOf(s) {
  const { x, y, w, h } = s.rect;
  const L = x;
  const T = y;
  const R = x + w;
  const B = y + h;
  const raw =
    s.kind === 'screen'
      ? [
          { ax: L, ay: B, bx: R, by: B, rot: 0 }, // 地面
          { ax: R, ay: B, bx: R, by: T, rot: 270 }, // 右墙（向上爬）
          { ax: R, ay: T, bx: L, by: T, rot: 180 }, // 天花板（倒挂）
          { ax: L, ay: T, bx: L, by: B, rot: 90 }, // 左墙（向下爬）
        ]
      : [
          { ax: L, ay: T, bx: R, by: T, rot: 0 }, // 窗口顶上
          { ax: R, ay: T, bx: R, by: B, rot: 90 }, // 窗口右侧
          { ax: R, ay: B, bx: L, by: B, rot: 180 }, // 窗口底下（倒挂）
          { ax: L, ay: B, bx: L, by: T, rot: 270 }, // 窗口左侧
        ];
  return raw.map((e) => ({ ...e, len: Math.hypot(e.bx - e.ax, e.by - e.ay) }));
}

function pointAt(e, t) {
  const k = e.len > 0 ? t / e.len : 0;
  return { x: e.ax + (e.bx - e.ax) * k, y: e.ay + (e.by - e.ay) * k };
}

function centerFor(contact, rot) {
  const n = NORMALS[rot];
  const off = E.catSize / 2 - E.catSize * 0.04;
  return { x: contact.x + n[0] * off, y: contact.y + n[1] * off };
}

/**
 * 小猫中心要在屏幕工作区内。只看中心而不是整个身体：沿边绕过拐角（地面→墙、窗口顶→侧面）时
 * 身体会短暂探出角外，那是正常的；只有中心跑出屏幕（比如窗口贴着屏幕边）才算不可站。
 */
function bodyValid(cx, cy) {
  const wa = screen.getDisplayNearestPoint({ x: Math.round(cx), y: Math.round(cy) }).workArea;
  return cx >= wa.x - 2 && cx <= wa.x + wa.width + 2 && cy >= wa.y - 2 && cy <= wa.y + wa.height + 2;
}

function occluded(surf, p) {
  // 屏幕四边永远算可见（全屏软件时就是它的内侧边缘）
  return surf.kind === 'window' && isCovered(E.occluders, surf.z, p);
}

function validContact(surf, contact, rot) {
  const c = centerFor(contact, rot);
  return bodyValid(c.x, c.y) && !occluded(surf, contact);
}

function computeSurfaces() {
  const display = screen.getDisplayNearestPoint({ x: Math.round(E.cx), y: Math.round(E.cy) });
  const wa = display.workArea;
  const out = [{ id: 'screen', kind: 'screen', rect: { x: wa.x, y: wa.y, w: wa.width, h: wa.height }, z: Infinity }];
  const alive = new Set();
  const occluders = [];
  tracker.getWindows().forEach((w, z) => {
    // 最大化 / 铺满屏幕的窗口不当作表面，但仍然挡住后面的窗口。
    if (!isPerchable(w, wa)) {
      occluders.push({ z, rect: { x: w.x, y: w.y, w: w.w, h: w.h } });
      return;
    }
    alive.add(w.id);
    let s = E.smoothed.get(w.id);
    if (!s) {
      s = { x: w.x, y: w.y, w: w.w, h: w.h };
    } else {
      // 窗口被拖动时平滑跟随，掩盖 250 ms 一次的快照间隔。
      const k = 0.4;
      for (const key of ['x', 'y', 'w', 'h']) {
        s[key] += (w[key] - s[key]) * k;
        if (Math.abs(w[key] - s[key]) < 0.5) s[key] = w[key];
      }
    }
    E.smoothed.set(w.id, s);
    out.push({ id: w.id, kind: 'window', rect: s, z });
    occluders.push({ z, rect: s });
  });
  for (const id of E.smoothed.keys()) if (!alive.has(id)) E.smoothed.delete(id);
  E.surfs = out;
  E.occluders = occluders;
  E.surfMap = new Map(out.map((s) => [s.id, s]));
}

function distToRect(p, r) {
  const dx = Math.max(r.x - p.x, 0, p.x - (r.x + r.w));
  const dy = Math.max(r.y - p.y, 0, p.y - (r.y + r.h));
  return Math.hypot(dx, dy);
}

// ---------- 选落脚点 ----------
function pickRandomTarget(uprightOnly) {
  const here = { x: E.cx, y: E.cy };
  const pool = E.surfs.filter(
    (s) => s.id !== (E.surf && E.surf.id) && (s.kind === 'screen' || distToRect(here, s.rect) < 520),
  );
  if (!pool.length) return null;
  const weighted = pool.flatMap((s) => (s.kind === 'window' ? [s, s, s] : [s]));
  for (let i = 0; i < 16; i += 1) {
    const s = weighted[Math.floor(Math.random() * weighted.length)];
    const edges = edgesOf(s);
    const candidates = edges.map((e, idx) => ({ e, idx })).filter(({ e }) => !uprightOnly || e.rot === 0);
    const { e, idx } = candidates[Math.floor(Math.random() * candidates.length)];
    const t = e.len * rand(0.12, 0.88);
    const contact = pointAt(e, t);
    if (validContact(s, contact, e.rot)) {
      return { id: s.id, edge: idx, t, rot: e.rot, center: centerFor(contact, e.rot) };
    }
  }
  return null;
}

function pickNearest(uprightOnly) {
  const here = { x: E.cx, y: E.cy };
  let best = null;
  for (const s of E.surfs) {
    const edges = edgesOf(s);
    edges.forEach((e, idx) => {
      if (uprightOnly && e.rot !== 0) return;
      const vx = e.bx - e.ax;
      const vy = e.by - e.ay;
      const margin = Math.min(14, e.len / 2);
      const raw = ((here.x - e.ax) * vx + (here.y - e.ay) * vy) / (e.len || 1);
      const t = nearestOnEdge(e, raw, margin, E.occluders, (q) => validContact(s, q, e.rot));
      if (t === null) return;
      const contact = pointAt(e, t);
      const score = Math.hypot(contact.x - here.x, contact.y - here.y) + (e.rot === 0 ? 0 : 70);
      if (!best || score < best.score) {
        best = { id: s.id, edge: idx, t, rot: e.rot, center: centerFor(contact, e.rot), score };
      }
    });
  }
  return best;
}

// ---------- 跳跃（起跳 → 空中 → 落地 三段）----------
function startJump(target, withCrouch) {
  const dist = Math.hypot(target.center.x - E.cx, target.center.y - E.cy);
  E.hop = null;
  E.jump = {
    fx: E.cx,
    fy: E.cy,
    tx: target.center.x,
    ty: target.center.y,
    t: 0,
    dur: clamp(0.3 + dist / 1100, 0.35, 0.9),
    arc: Math.min(130, 30 + dist * 0.25),
    target,
    // 主动跳才有下蹲蓄力；被拖拽后落下 / 窗口消失时直接掉下去
    stage: withCrouch ? 'pre' : 'air',
    wait: withCrouch ? 0.2 : 0,
  };
  E.mode = 'jump';
  E.rot = target.rot;
  if (Math.abs(target.center.x - E.cx) > 6) E.flip = target.center.x > E.cx;
}

function relocate(uprightOnly, withCrouch) {
  const target = pickNearest(uprightOnly);
  if (target) {
    startJump(target, !!withCrouch);
    return;
  }
  // 实在找不到：直接放回屏幕地面中央。
  const screenSurf = E.surfMap.get('screen');
  const e = edgesOf(screenSurf)[0];
  E.surf = { id: 'screen', edge: 0, t: e.len / 2 };
  E.mode = 'surface';
  E.rot = 0;
}

/** 开始一段停顿，并决定停下来时做什么（情境 sit / fidget / sleep，见 figure-slots.json）。 */
function pickFidget(ms) {
  // 醒着为主：大多坐着发呆，常做小动作（舔毛 / 伸懒腰 …），只有长时间休息时才偶尔睡一下。
  if (ms < 1800) return 'sit';
  const r = Math.random();
  if (r < 0.5) return 'sit';
  if (r < 0.92 || ms < 20000) return 'fidget';
  return 'sleep';
}

function startPause(now, ms) {
  E.pauseUntil = now + ms;
  E.walkUntil = E.pauseUntil + rand(...cfg().walk);
  E.dir = Math.random() < 0.5 ? 1 : -1;
  E.fidget = pickFidget(ms);
  E.fidgetAt = now + rand(8000, 20000);
}

// ---------- 每帧 ----------
function tickJump(dt) {
  const j = E.jump;
  if (j.stage === 'pre') {
    j.wait -= dt;
    if (j.wait <= 0) j.stage = 'air';
    return { phase: 'jumpstart' };
  }
  if (j.stage === 'air') {
    j.t += dt / j.dur;
    const s = Math.min(1, j.t);
    const e = s * s * (3 - 2 * s);
    E.cx = j.fx + (j.tx - j.fx) * e;
    E.cy = j.fy + (j.ty - j.fy) * e - Math.sin(Math.PI * s) * j.arc;
    if (j.t >= 1) {
      E.cx = j.tx;
      E.cy = j.ty;
      E.surf = { id: j.target.id, edge: j.target.edge, t: j.target.t };
      j.stage = 'post';
      j.wait = 0.3;
    }
    return { airborne: true, phase: 'jumpair' };
  }
  j.wait -= dt;
  if (j.wait <= 0) {
    E.mode = 'surface';
    E.jump = null;
    startPause(Date.now(), rand(3000, 8000));
  }
  return { phase: 'jumpland' };
}

const HOP_PRE = 0.15;
const HOP_AIR = 0.6;
const HOP_POST = 0.3;

function tickSurface(dt, now) {
  if (E.mode === 'jump') return tickJump(dt);

  const surf = E.surf && E.surfMap.get(E.surf.id);
  if (!surf) {
    relocate(E.focus, false);
    return { airborne: false };
  }
  const edges = edgesOf(surf);
  let idx = E.surf.edge;
  let e = edges[idx];
  let t = clamp(E.surf.t, 0, e.len);
  let contact = pointAt(e, t);
  if (!validContact(surf, contact, e.rot)) {
    relocate(E.focus, false);
    return { airborne: false };
  }
  // 开始专注：站到“正着”的表面上（地面 / 窗口顶上），不要侧着或倒挂。
  if (E.focus && e.rot !== 0) {
    relocate(true, false);
    return { airborne: false };
  }
  if (E.focus) E.hop = null;

  const hop = E.hop;
  const hopStill = !!hop && hop.stage !== 'air';
  const pausing = now < E.pauseUntil;
  // 鼠标靠近小猫时原地等着，不要在用户想点它（或点它旁边的东西）时跑开
  const cursor = screen.getCursorScreenPoint();
  const nearCursor = Math.hypot(cursor.x - E.cx, cursor.y - E.cy) < Math.max(E.w, E.h);
  const stationary = E.focus || now < E.holdUntil || pausing || hopStill || nearCursor;
  // 睡着了就睡到这次休息结束，不要睡一会儿醒一会儿
  if (pausing && now > E.fidgetAt && E.fidget !== 'sleep') {
    E.fidget = pickFidget(E.pauseUntil - now);
    E.fidgetAt = now + rand(8000, 20000);
  }
  let walking = false;
  let phase = '';
  let lift = 0;

  if (hop) {
    hop.t += dt;
    if (hop.stage === 'pre') {
      phase = 'jumpstart';
      if (hop.t >= HOP_PRE) {
        hop.stage = 'air';
        hop.t = 0;
      }
    } else if (hop.stage === 'air') {
      phase = 'jumpair';
      lift = Math.sin(Math.PI * Math.min(1, hop.t / HOP_AIR)) * 55;
      if (hop.t >= HOP_AIR) {
        hop.stage = 'post';
        hop.t = 0;
      }
    } else {
      phase = 'jumpland';
      if (hop.t >= HOP_POST) {
        E.hop = null;
        E.nextHopAt = now + rand(...cfg().hop);
      }
    }
  }

  if (!stationary) {
    if (!hop && now > E.walkUntil) {
      if (Math.random() < cfg().jump) {
        const target = pickRandomTarget(false);
        if (target) {
          E.surf = { id: surf.id, edge: idx, t };
          startJump(target, true);
          return { phase: 'jumpstart' };
        }
      }
      startPause(now, rand(...cfg().pause));
    } else {
      // 走着走着忽然跳起来
      if (!hop && now > E.nextHopAt && Math.random() < dt * 0.2) {
        E.hop = { stage: 'pre', t: 0 };
        E.nextHopAt = Infinity;
        return tickSurface(0, now);
      }
      const speed = hop ? WALK_SPEED * 1.5 : WALK_SPEED;
      let nt = t + speed * dt * E.dir;
      let ni = idx;
      let ne = e;
      while (nt > ne.len) {
        nt -= ne.len;
        ni = (ni + 1) % 4;
        ne = edges[ni];
      }
      while (nt < 0) {
        ni = (ni + 3) % 4;
        ne = edges[ni];
        nt += ne.len;
      }
      const next = pointAt(ne, nt);
      if (validContact(surf, next, ne.rot)) {
        idx = ni;
        e = ne;
        t = nt;
        contact = next;
        walking = true;
        E.flip = E.dir > 0;
      } else {
        // 前面是屏幕外 / 被别的窗口挡住：掉头，歇一下。
        E.hop = null;
        const back = -E.dir;
        startPause(now, rand(500, 1500));
        E.dir = back;
      }
    }
  }
  E.surf = { id: surf.id, edge: idx, t };
  E.rot = e.rot;
  const c = centerFor(contact, e.rot);
  const n = NORMALS[e.rot];
  E.cx = c.x + n[0] * lift;
  E.cy = c.y + n[1] * lift;
  const fidget =
    !E.focus && !hop && now >= E.holdUntil && now < E.pauseUntil && !walking ? E.fidget : '';
  return { airborne: !!hop && hop.stage === 'air', walking: walking && !(hop && hop.stage === 'air'), phase, fidget };
}

/**
 * 逗猫：小猫的注意力始终在玩具上（一直朝着玩具），按距离和玩具动没动在三种玩法里切换：
 * - chase  追：玩具远 / 跑开了，冲过去（停在够得着的地方，不会冲过头）；
 * - crouch 准备扑：玩具在不远处停下或慢慢动，压低身子、屁股扭一扭，盯一会儿就扑过去；
 * - paw    拨弄：玩具就在跟前，坐着用爪子拨它。
 * 玩具被推到身上时只慢慢往后挪一点（还盯着玩具），不再掉头跑开。
 */
function tickFree(dt, now) {
  const f = E.free;
  const t = toy.update(dt);
  const cursor = screen.getCursorScreenPoint();
  if (t.speed > 40) f.stillSince = now;
  E.rot = 0;
  let walking = false;
  let running = false;
  let airborne = false;
  let phase = '';
  const dx = E.cx - t.x;
  const dy = E.cy - t.y;
  const dist = Math.hypot(dx, dy) || 1;
  const S = E.catSize;
  // 爪子够得着的距离：小猫坐在这里拨弄玩具
  const reach = S * 0.62 + 10;
  // 再近就挡住鼠标了（鼠标在猫身上时小猫窗口会接住点击）
  const tooClose = S * 0.5 + 8;
  // 比这更远就去追
  const far = S * 1.9 + 60;

  if (now < f.landUntil) {
    phase = 'pounceland';
  } else if (f.pounce) {
    const p = f.pounce;
    if (p.pre > 0) {
      p.pre -= dt;
      phase = 'pouncestart';
    } else {
      p.t += dt / p.dur;
      if (p.t >= 1) {
        E.cx = p.tx;
        E.cy = p.ty;
        f.pounce = null;
        f.landUntil = now + 320;
        f.nextPounceAt = now + 320 + rand(1500, 3500);
        // 落地后爪子按着玩具拨一会儿
        f.act = 'paw';
        f.actSince = now + 320;
        phase = 'pounceland';
      } else {
        // 一口气扑到玩具跟前（以前的曲线扑出去又弹回原地，看着像跑开了）
        const k = 1 - (1 - p.t) ** 2;
        E.cx = p.fx + (p.tx - p.fx) * k;
        E.cy = p.fy + (p.ty - p.fy) * k - Math.sin(Math.PI * p.t) * p.arc;
        airborne = true;
        phase = 'pounceair';
      }
    }
  } else {
    // 玩法切换（带一点滞后，不会来回抖）
    const moving = t.speed > 60;
    const fast = t.speed > 420;
    let act = f.act || 'crouch';
    if (act === 'chase') {
      if (dist <= reach + 4) act = 'paw';
      else if (!moving && dist < far * 0.8) act = 'crouch';
    } else if (dist > far || (fast && dist > reach * 1.6)) {
      act = 'chase';
    } else if (dist <= reach + 12) {
      act = 'paw';
    } else if (act === 'paw' && dist > reach * 1.5) {
      act = 'crouch';
    }
    if (act !== f.act) {
      f.act = act;
      f.actSince = now;
      if (act === 'crouch') f.crouchFor = rand(700, 1700);
    }

    if (act === 'chase') {
      // 冲到够得着的地方，越远跑得越快
      const gap = dist - reach;
      const speed = Math.min(620, Math.max(160, gap * 4.5));
      const move = Math.min(speed * dt, gap);
      E.cx -= (dx / dist) * move;
      E.cy -= (dy / dist) * move;
      walking = true;
      running = speed > 240;
    } else if (act === 'crouch') {
      // 压低身子往前蹭一点点，盯够了就扑
      if (dist > reach * 1.35) {
        const move = Math.min(45 * dt, dist - reach * 1.35);
        E.cx -= (dx / dist) * move;
        E.cy -= (dy / dist) * move;
      }
      const ready =
        now - f.actSince > f.crouchFor && now > f.nextPounceAt && now >= E.holdUntil && t.speed < 220;
      if (ready) {
        // 扑到玩具跟前（爪子正好按在玩具上），不扑过头
        const land = Math.max(tooClose + 4, reach * 0.85);
        f.pounce = {
          fx: E.cx,
          fy: E.cy,
          tx: t.x + (dx / dist) * land,
          ty: t.y + (dy / dist) * land,
          t: 0,
          pre: 0.18,
          dur: clamp(0.3 + dist / 1400, 0.35, 0.7),
          arc: clamp(dist * 0.25, 18, 70),
        };
        phase = 'pouncestart';
      }
    } else if (act === 'paw') {
      // 坐着拨弄；玩具走开一点就跟着挪过去
      if (dist > reach + 6) {
        const move = Math.min(140 * dt, dist - reach);
        E.cx -= (dx / dist) * move;
        E.cy -= (dy / dist) * move;
      }
    }

    // 玩具 / 鼠标被推到猫身上：慢慢往后挪一点，眼睛还盯着玩具
    const mx = E.cx - cursor.x;
    const my = E.cy - cursor.y;
    const md = Math.hypot(mx, my) || 1;
    const near = Math.min(dist, md);
    if (!f.pounce && near < tooClose) {
      const ux = md < dist ? mx / md : dx / dist;
      const uy = md < dist ? my / md : dy / dist;
      const move = Math.min(120 * dt, tooClose - near);
      E.cx += ux * move;
      E.cy += uy * move;
    }
  }
  // 一直朝着玩具（死区避免玩具在正上方 / 正下方时来回翻）
  if (!airborne && Math.abs(t.x - E.cx) > S * 0.12) E.flip = t.x > E.cx;
  const tease = phase ? '' : f.act || '';

  // 留在屏幕工作区内（窗口整体不出界）
  const wa = screen.getDisplayNearestPoint({ x: Math.round(t.x), y: Math.round(t.y) }).workArea;
  E.cx = clamp(E.cx, wa.x + E.w / 2, wa.x + wa.width - E.w / 2);
  E.cy = clamp(E.cy, wa.y + E.h / 2, wa.y + wa.height - E.h / 2);
  return { walking, running, airborne, phase, pounce: !!f.pounce, tease: walking ? 'chase' : tease };
}

/**
 * 把窗口放到小猫中心。窗口比猫大一圈（透明边），猫贴着显示器边缘时这圈透明边会伸到旁边的显示器上；
 * 两块屏缩放比例不同（比如 100% + 125%）时，Windows / Electron 会反复按另一块屏的 DPI 改窗口尺寸，
 * 小猫就一直闪。所以窗口始终整个留在小猫所在的那块屏里，挪开的距离通过 offset 告诉页面，
 * 页面把猫反向平移回去——猫看起来仍然贴着边，只是透明边没出界。
 */
// ---------- 上班：跑到屏幕右下角（主显示器，任务栏托盘那边）----------
function workSpot() {
  const wa = screen.getPrimaryDisplay().workArea;
  const contact = { x: wa.x + wa.width - E.catSize * 0.5 - 16, y: wa.y + wa.height };
  return { wa, contact, center: centerFor(contact, 0) };
}

/**
 * 开始番茄钟时：小猫先跳到地面（不在地面上的话），再跑到右下角，到了才调用 onArrive
 * （主进程据此切到工作模式并开始倒计时）。不管是否开着自由活动都会跑过去。
 */
function goToWork(onArrive) {
  cancelCommute();
  if (!E.win || E.win.isDestroyed() || !E.win.isVisible() || E.dragging) {
    onArrive();
    return;
  }
  if (E.tease) stopTease();
  syncCenter();
  const spot = workSpot();
  E.jump = null;
  E.hop = null;
  E.fidget = '';
  E.commute = { onArrive, jump: null, speed: 0 };
  E.mode = 'commute';
  // 已经在目标所在的地面上：直接跑；否则先跳下去
  if (Math.abs(E.cy - spot.center.y) > 6 || E.rot !== 0) {
    const tx = clamp(E.cx, spot.wa.x + E.catSize, spot.wa.x + spot.wa.width - E.catSize);
    const dist = Math.hypot(tx - E.cx, spot.center.y - E.cy);
    E.commute.jump = {
      fx: E.cx,
      fy: E.cy,
      tx,
      ty: spot.center.y,
      t: 0,
      dur: clamp(0.35 + dist / 1600, 0.4, 1.0),
      arc: Math.min(140, 40 + dist * 0.2),
      stage: 'pre',
      wait: 0.2,
    };
    if (Math.abs(tx - E.cx) > 6) E.flip = tx > E.cx;
  }
  log.info('pet-roam', 'Going to work spot', { from: { x: Math.round(E.cx), y: Math.round(E.cy) } });
  E.last = Date.now();
  schedule();
}

/** 取消上班途中的奔跑（番茄钟被停掉了），不回调。 */
function cancelCommute() {
  if (!E.commute) return;
  E.commute = null;
  if (E.mode === 'commute') {
    if (E.roam) settleToSurface();
    else E.mode = 'surface';
  }
}

function arriveAtWork() {
  const c = E.commute;
  E.commute = null;
  const spot = workSpot();
  E.cx = spot.center.x;
  E.cy = spot.center.y;
  E.rot = 0;
  E.flip = false;
  E.mode = 'surface';
  E.surf = { id: 'screen', edge: 0, t: spot.contact.x - spot.wa.x };
  log.info('pet-roam', 'Arrived at work spot');
  if (c) c.onArrive();
}

function tickCommute(dt) {
  const c = E.commute;
  const spot = workSpot();
  E.rot = 0;
  const j = c.jump;
  if (j) {
    if (j.stage === 'pre') {
      j.wait -= dt;
      if (j.wait <= 0) j.stage = 'air';
      return { phase: 'jumpstart' };
    }
    if (j.stage === 'air') {
      j.t += dt / j.dur;
      const k = Math.min(1, j.t);
      const e = k * k * (3 - 2 * k);
      E.cx = j.fx + (j.tx - j.fx) * e;
      E.cy = j.fy + (j.ty - j.fy) * e - Math.sin(Math.PI * k) * j.arc;
      if (j.t >= 1) {
        E.cx = j.tx;
        E.cy = j.ty;
        j.stage = 'post';
        j.wait = 0.25;
      }
      return { airborne: true, phase: 'jumpair' };
    }
    j.wait -= dt;
    if (j.wait <= 0) c.jump = null;
    return { phase: 'jumpland' };
  }
  E.cy = spot.center.y;
  const dx = spot.center.x - E.cx;
  if (Math.abs(dx) < 3) {
    arriveAtWork();
    return {};
  }
  // 再远也在 2.5 秒左右跑到
  if (!c.speed) c.speed = Math.max(380, Math.abs(dx) / 2.5);
  E.cx += Math.sign(dx) * Math.min(Math.abs(dx), c.speed * dt);
  E.flip = dx > 0;
  return { walking: true, running: true };
}

function place() {
  let x = Math.round(E.cx - E.w / 2);
  let y = Math.round(E.cy - E.h / 2);
  const d = screen.getDisplayNearestPoint({ x: Math.round(E.cx), y: Math.round(E.cy) }).bounds;
  if (E.w <= d.width) x = clamp(x, d.x, d.x + d.width - E.w);
  if (E.h <= d.height) y = clamp(y, d.y, d.y + d.height - E.h);
  E.offset = { x: Math.round(E.cx - E.w / 2) - x, y: Math.round(E.cy - E.h / 2) - y };
  if (x === E.lastPlace.x && y === E.lastPlace.y) return;
  E.lastPlace = { x, y };
  E.win.setBounds({ x, y, width: E.w, height: E.h });
}

function publish(extra) {
  const view = {
    type: 'motion',
    mode: E.dragging
      ? 'drag'
      : E.commute
        ? 'commute'
        : E.tease
          ? 'tease'
          : E.roam
            ? E.mode
            : 'off',
    rot: E.rot,
    flip: E.flip,
    walking: !!extra.walking,
    running: !!extra.running,
    airborne: !!extra.airborne,
    pounce: !!extra.pounce,
    tease: extra.tease || '',
    phase: extra.phase || '',
    fidget: extra.fidget || '',
    // 猫相对窗口中心的偏移（窗口被限制在一块屏里时）
    ox: E.dragging ? 0 : E.offset.x,
    oy: E.dragging ? 0 : E.offset.y,
  };
  const key = JSON.stringify(view);
  if (key === E.lastView) return;
  E.lastView = key;
  E.send(view);
}

function tick() {
  E.timer = null;
  const win = E.win;
  if (!win || win.isDestroyed() || !(E.roam || E.tease || E.commute || E.dragging)) return;
  const now = Date.now();
  const dt = clamp((now - E.last) / 1000, 0.001, 0.1);
  E.last = now;
  const b = win.getBounds();
  E.w = b.width;
  E.h = b.height;

  try {
    if (E.dragging) {
      followCursor();
      publish({});
    } else {
      let extra;
      if (E.commute) {
        extra = tickCommute(dt);
      } else {
        computeSurfaces();
        extra = E.tease ? tickFree(dt, now) : tickSurface(dt, now);
      }
      place();
      publish(extra);
    }
  } catch (error) {
    log.error('pet-roam', 'Tick failed', error);
  }
  schedule();
}

function schedule() {
  if (E.timer || !(E.roam || E.tease || E.commute || E.dragging)) return;
  const fast = E.tease || E.mode === 'jump' || E.dragging || !!E.commute;
  E.timer = setTimeout(tick, fast ? 16 : 33);
  E.last = E.last || Date.now();
}

function syncCenter() {
  if (!E.win || E.win.isDestroyed()) return;
  const b = E.win.getBounds();
  E.w = b.width;
  E.h = b.height;
  E.cx = b.x + b.width / 2 + E.offset.x;
  E.cy = b.y + b.height / 2 + E.offset.y;
  E.lastPlace = { x: b.x, y: b.y };
}

/** 回到表面模式并让小猫“落”到最近的表面（拖拽松手、逗猫结束、开启自由活动时）。 */
function settleToSurface() {
  syncCenter();
  E.mode = 'surface';
  E.surf = null;
  E.jump = null;
  E.hop = null;
  E.fidget = '';
  E.pauseUntil = 0;
  // 刚落下 / 刚开启时先休息一阵，不要立刻跑
  E.pauseUntil = Date.now() + rand(...cfg().pause) * 0.4;
  E.walkUntil = E.pauseUntil + rand(...cfg().walk);
  E.fidget = pickFidget(E.pauseUntil - Date.now());
  E.fidgetAt = Date.now() + rand(8000, 20000);
}

// ---------- 对外接口 ----------
/**
 * 小猫窗口比猫大一圈（还要给气泡留地方），而且小猫会沿窗口顶部 / 屏幕边缘走，
 * 这个方块会盖住标题栏按钮、滚动条、任务栏。所以窗口默认点击穿透，
 * 只有鼠标在猫身上（或正在拖拽）时才接收鼠标。小猫始终在窗口正中，直接用鼠标位置判断即可。
 */
function hitTest() {
  const win = E.win;
  if (!win || win.isDestroyed()) return;
  let inside = E.dragging;
  if (!inside) {
    const p = screen.getCursorScreenPoint();
    const b = win.getBounds();
    const half = E.catSize / 2 + 6;
    const cx = b.x + b.width / 2 + E.offset.x;
    const cy = b.y + b.height / 2 + E.offset.y;
    inside = Math.abs(p.x - cx) <= half && Math.abs(p.y - cy) <= half;
  }
  if (inside !== E.interactive) {
    E.interactive = inside;
    win.setIgnoreMouseEvents(!inside);
  }
}

function setLevel(level) {
  if (LEVELS[level]) E.level = level;
}

function init(win, { send, loadToyPage }) {
  if (E.hitTimer) clearInterval(E.hitTimer);
  E.hitTimer = setInterval(hitTest, 40);
  E.win = win;
  E.send = send;
  E.loadToyPage = loadToyPage;
  syncCenter();
}

function setRoam(enabled) {
  enabled = !!enabled;
  if (enabled === E.roam) return;
  E.roam = enabled;
  log.info('pet-roam', 'Free roam', { enabled });
  if (enabled) {
    tracker.start();
    if (!E.tease && !E.dragging) settleToSurface();
    E.last = Date.now();
    schedule();
  } else {
    tracker.stop();
    E.surfs = [];
    E.occluders = [];
    if (!E.tease) {
      E.rot = 0;
      E.mode = 'surface';
      publish({});
    }
  }
}

function setFocus(active) {
  E.focus = !!active;
  if (!E.focus) cancelCommute();
  if (E.focus && E.tease) stopTease();
}

/** 拖拽中：窗口放到光标处（猫中心 = 光标 − 抓取点）。 */
function followCursor() {
  if (!E.grab || !E.win || E.win.isDestroyed()) return;
  const b = dragBounds(screen.getCursorScreenPoint(), E.grab);
  E.w = b.width;
  E.h = b.height;
  E.cx = b.x + b.width / 2;
  E.cy = b.y + b.height / 2;
  if (b.x === E.lastPlace.x && b.y === E.lastPlace.y) return;
  E.lastPlace = { x: b.x, y: b.y };
  E.win.setBounds(b);
}

function setDragging(active) {
  active = !!active;
  if (active === E.dragging) return;
  E.dragging = active;
  if (!E.win || E.win.isDestroyed()) return;
  if (active) {
    // 上班路上被拎起来：不跑了，直接开始工作
    if (E.commute) {
      const c = E.commute;
      E.commute = null;
      E.mode = 'surface';
      c.onArrive();
    }
    // 记下光标抓在猫身上的哪个位置，之后窗口跟着系统光标走（见 pet-drag.cjs）；
    // 拖拽时猫回到窗口正中
    E.grab = grabFor(E.win.getBounds(), E.offset, screen.getCursorScreenPoint());
    E.offset = { x: 0, y: 0 };
    followCursor();
    E.jump = null;
    E.hop = null;
    // 被拎起来的猫总是正着的（不再贴墙 / 倒挂）；松手后落到最近的表面时再按表面转
    E.rot = 0;
    publish({});
    schedule();
    return;
  }
  E.grab = null;
  syncCenter();
  if (E.tease) return;
  if (E.roam) {
    settleToSurface();
  }
}

function setCatSize(px) {
  if (px > 20 && px < 800) E.catSize = px;
}

function hold(ms) {
  E.holdUntil = Math.max(E.holdUntil, Date.now() + ms);
}

function startTease() {
  if (E.tease) return;
  E.tease = true;
  E.mode = 'free';
  E.jump = null;
  E.free = {
    stillSince: Date.now(),
    pounce: null,
    landUntil: 0,
    nextPounceAt: Date.now() + 1500,
    act: 'crouch',
    actSince: Date.now(),
    crouchFor: 1200,
  };
  syncCenter();
  toy.create(E.loadToyPage);
  log.info('pet-roam', 'Tease mode started', { toy: toy.getToyId() });
  E.last = Date.now();
  schedule();
}

function stopTease() {
  if (!E.tease) return;
  E.tease = false;
  E.free = null;
  toy.destroy();
  log.info('pet-roam', 'Tease mode stopped');
  if (E.roam) {
    settleToSurface();
  } else {
    E.rot = 0;
    E.mode = 'surface';
    publish({});
  }
}

function shutdown() {
  if (E.hitTimer) clearInterval(E.hitTimer);
  E.hitTimer = null;
  if (E.timer) clearTimeout(E.timer);
  E.timer = null;
  E.roam = false;
  E.tease = false;
  E.commute = null;
  tracker.stop();
  toy.destroy();
}

module.exports = {
  init,
  setRoam,
  setFocus,
  setDragging,
  setCatSize,
  hold,
  startTease,
  stopTease,
  shutdown,
  setLevel,
  goToWork,
  cancelCommute,
  isCommuting: () => !!E.commute,
  getLevel: () => E.level,
  isRoaming: () => E.roam,
  isTeasing: () => E.tease,
};
