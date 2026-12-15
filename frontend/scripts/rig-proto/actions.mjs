// 程序生成的动作：每个动作是“时间 → 姿势”的函数（t 从 0 到 1，循环动作首尾相接）。
// 角度约定（屏幕坐标，y 向下）：rot 为正 = 顺时针。猫朝右，所以
//   腿：负 = 往前（朝头）摆，正 = 往后摆；尾巴：负 = 往后倒，正 = 往前；
//   头：正 = 低头；hips：正 = 屁股抬高；chest：正 = 胸口压低。

const TAU = Math.PI * 2;
const S = Math.sin;
const C = Math.cos;
const ease = (k) => k * k * (3 - 2 * k); // smoothstep

/** 四条腿的摆动，paw 反向弯一点，让脚掌更贴地。 */
function legs(bn, bf, fn, ff, bend = 0.5) {
  return {
    legBN: { rot: bn }, pawBN: { rot: -bn * bend },
    legBF: { rot: bf }, pawBF: { rot: -bf * bend },
    legFN: { rot: fn }, pawFN: { rot: -fn * bend },
    legFF: { rot: ff }, pawFF: { rot: -ff * bend },
  };
}

/** 尾巴三节依次延迟，像鞭子一样甩。 */
function tail(base, amp, phase, lag = 0.7) {
  return {
    tail1: { rot: base + amp * S(phase) },
    tail2: { rot: base * 0.4 + amp * 1.3 * S(phase - lag) },
    tail3: { rot: base * 0.2 + amp * 1.7 * S(phase - lag * 2) },
  };
}

/**
 * 按帧排的“关键姿势 + 停顿”：[[值, 停几帧], …] 展开成每帧一个值。
 * 静止类动作用它：摆到一个姿势就停住，只在换姿势的一帧里变化，像素画不会抖。
 */
function steps(seq) {
  return seq.flatMap(([v, n]) => Array(n).fill(v));
}

/** 尾巴三节按同一个角度比例摆（停顿用，不做相位差）。 */
const tailAt = (a) => ({ tail1: { rot: a * 0.5 }, tail2: { rot: a * 0.8 }, tail3: { rot: a } });

// —— 静止类动作的时间表（每个数组的长度 = 帧数）——
const IDLE_BREATH = steps([[0, 12], [-1, 12]]); // 头整像素上下 1 格 = 呼吸
const IDLE_TAIL = steps([[0, 8], [3, 1], [6, 7], [3, 1], [0, 7]]);
const SIT_TILT = steps([[0, 10], [3, 1], [6, 9], [3, 1], [0, 11]]);
const SIT_BREATH = steps([[0, 8], [-1, 8], [0, 8], [-1, 8]]);
const SIT_TAIL = steps([[0, 6], [5, 1], [10, 6], [5, 1], [0, 6], [-5, 1], [-10, 6], [-5, 1], [0, 4]]);
const WATCH_HEAD = steps([[0, 4], [-5, 1], [-10, 6], [-5, 1], [0, 4], [5, 1], [10, 6], [5, 1]]);
const WATCH_TWITCH = steps([[0, 2], [14, 2], [0, 10], [14, 2], [0, 8]]);
const SLEEP_BREATH = steps([[0, 12], [1, 12]]);
const SLEEP_EAR = steps([[0, 16], [-12, 1], [0, 1], [-12, 1], [0, 5]]);

export const ACTIONS = [
  {
    id: 'idle', name: '闲置（呼吸）', rig: 'STAND', frames: IDLE_BREATH.length, delay: 120,
    pose: (t, i) => ({ bones: { head: { dy: IDLE_BREATH[i] }, ...tailAt(IDLE_TAIL[i]) } }),
  },
  {
    id: 'walk', name: '走路', rig: 'STAND', frames: 12, delay: 90,
    pose: (t) => {
      const p = TAU * t;
      const a = -16 * S(p); // 对角线的两条腿一起
      return {
        root: { y: -2.5 * (1 - C(2 * p)) / 2 },
        bones: {
          ...legs(a, -a, -a, a),
          chest: { rot: 1.2 * S(2 * p) }, hips: { rot: -1.2 * S(2 * p) },
          head: { rot: 1.5 * S(2 * p + 0.5) },
          ...tail(0, 5, p),
        },
      };
    },
  },
  {
    id: 'run', name: '奔跑', rig: 'STAND', frames: 8, delay: 70,
    pose: (t) => {
      const p = TAU * t;
      const rootRot = 3 * S(p);
      const chestRot = 3 * S(p);
      return {
        root: { y: -7 * Math.max(0, S(p + 0.6)), rot: rootRot, sx: 1 + 0.05 * S(p) },
        bones: {
          ...legs(32 * S(p), 32 * S(p + 0.45), 32 * S(p + Math.PI), 32 * S(p + Math.PI + 0.45), 0.7),
          hips: { rot: 6 * S(p) }, chest: { rot: chestRot },
          // 头抵消身体的转动，跑起来头保持稳定
          head: { rot: -2 - (rootRot + chestRot) * 0.8 },
          ...tail(-30, 7, p, 0.8),
        },
      };
    },
  },
  {
    id: 'jumpstart', name: '起跳（蓄力）', rig: 'STAND', frames: 4, delay: 60,
    pose: (t, i) => {
      const k = ease(i / 3);
      return {
        root: { sy: 1 - 0.14 * k, sx: 1 + 0.06 * k },
        bones: { ...legs(10 * k, 8 * k, -10 * k, -8 * k), hips: { rot: 5 * k }, head: { rot: 4 * k }, ...tail(-10 * k, 0, 0) },
      };
    },
  },
  {
    id: 'jumpair', name: '空中', rig: 'STAND', frames: 6, delay: 80,
    pose: (t) => {
      const p = TAU * t;
      const f = 4 * S(p);
      return {
        root: { sy: 1.06, sx: 0.96 },
        bones: {
          legBN: { rot: 42 + f }, pawBN: { rot: -12 },
          legBF: { rot: 36 + f }, pawBF: { rot: -10 },
          legFN: { rot: -42 - f }, pawFN: { rot: 15 },
          legFF: { rot: -36 - f }, pawFF: { rot: 12 },
          chest: { rot: -6 }, hips: { rot: -3 },
          head: { rot: -6 },
          ...tail(-25, 4, p),
        },
      };
    },
  },
  {
    id: 'jumpland', name: '落地', rig: 'STAND', frames: 5, delay: 60,
    pose: (t, i) => {
      const k = [1, 0.75, 0.45, 0.2, 0][i];
      return {
        root: { sy: 1 - 0.16 * k, sx: 1 + 0.08 * k },
        bones: { ...legs(-12 * k, -10 * k, 12 * k, 10 * k), head: { rot: 6 * k }, ...tail(-12 * k, 0, 0) },
      };
    },
  },
  {
    id: 'teasecrouch', name: '准备扑（扭屁股）', rig: 'STAND', frames: 10, delay: 80,
    pose: (t) => {
      const p = TAU * t;
      return {
        root: { sy: 0.86, sx: 1.05, x: 2.5 * S(2 * p), rot: 1.5 * S(2 * p) },
        bones: {
          ...legs(-6, -4, 6, 4),
          chest: { rot: 6 }, hips: { rot: 6 + 4 * S(2 * p) },
          head: { rot: 3 },
          tail1: { rot: -35 }, tail2: { rot: -10 }, tail3: { rot: 18 * S(2 * p + 1) },
        },
      };
    },
  },
  {
    id: 'play', name: '调皮（蹬腿）', rig: 'STAND', frames: 10, delay: 70,
    pose: (t) => {
      const p = TAU * t;
      return {
        root: { rot: -4, y: -1.5 * S(2 * p) },
        bones: {
          legBN: { rot: 30 + 30 * S(2 * p) }, pawBN: { rot: 20 * S(2 * p + 1) },
          hips: { rot: 8 + 3 * S(2 * p) },
          head: { rot: -4 + 3 * S(2 * p) },
          ...tail(0, 10, 2 * p),
        },
      };
    },
  },
  {
    id: 'sit', name: '坐下发呆（歪头、甩尾）', rig: 'SIT', frames: SIT_TILT.length, delay: 120,
    pose: (t, i) => ({ bones: { head: { rot: SIT_TILT[i], dy: SIT_BREATH[i] }, ...tailAt(SIT_TAIL[i]) } }),
  },
  {
    id: 'teasewatch', name: '盯着玩具（头跟着转）', rig: 'SIT', frames: WATCH_HEAD.length, delay: 90,
    pose: (t, i) => ({ bones: { head: { rot: WATCH_HEAD[i] }, tail3: { rot: WATCH_TWITCH[i] } } }),
  },
  {
    id: 'sleep', name: '趴着睡（呼吸、抖耳朵）', rig: 'SLEEP', frames: SLEEP_BREATH.length, delay: 180,
    pose: (t, i) => ({ bones: { head: { dy: SLEEP_BREATH[i] }, earR: { rot: SLEEP_EAR[i] } } }),
  },
  {
    id: 'drag', name: '被拎起来', rig: 'STAND', frames: 10, delay: 90,
    pose: (t) => {
      const p = TAU * t;
      return {
        root: { sy: 1.08, sx: 0.97 },
        bones: {
          ...legs(8 * S(p), 8 * S(p + 1), 8 * S(p + 2), 8 * S(p + 3), 1.2),
          head: { rot: -5 + 3 * S(p) },
          ...tail(0, 10, p),
        },
      };
    },
  },
];
