// 角色（figure）包的类型和解析用的纯函数。形状和主进程 electron/figure-schema.cjs（cleanFigure）、
// electron/figures.cjs（info）、electron/figure-food.cjs（snapshot / award）产生的数据一致。
// 这个文件不能 import JSON 或用 DOM：tests/figure.test.ts 直接用 node --test 跑它。
// 情境列表（electron/figure-slots.json）由调用方作为数据传进来。

/** 叠加在动作上的 CSS 动效。 */
export type Motion = 'none' | 'breathe' | 'bob' | 'cheer' | 'hop';

/** 发放食物的时机（程序定义的固定列表）。 */
export type RewardTrigger = 'pomodoro' | 'task' | 'sprint';

export interface FigureAction {
  name: string;
  /** l = 朝左，r = 朝右（文件名，相对角色的 baseUrl） */
  files: { l?: string; r?: string };
  motion: Motion;
  /** 单独的显示大小（覆盖 figure.size） */
  size?: number;
}

export interface FigureBehavior {
  idle: string[];
  focus: string[];
  paused: string[];
  break: string[];
  celebrate: { actions: string[]; seconds: number };
  random: { actions: string[]; minMinutes: number; maxMinutes: number; seconds: number }[];
  /** 闲置时按时间段（HH:mm，可跨午夜）替换闲置动作 */
  schedule: { from: string; to: string; actions: string[] }[];
}

export interface FigureFood {
  id: string;
  name: string;
  unit: string;
  emoji: string;
  servingsPerUnit: number;
  earnedBy: { trigger: RewardTrigger; amount: number }[];
  eat: string[];
  eatSeconds: number;
  done: string[];
  toastEat: string;
  toastEmpty: string;
  icon?: string;
  builtinArt?: 'treat' | 'kibble';
}

export interface Figure {
  schemaVersion: 1;
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  pixelated: boolean;
  size: number;
  texts: { noun: string; feedMenu: string; teaseMenu: string };
  actions: Record<string, FigureAction>;
  /** 情境 id（electron/figure-slots.json）→ 动作 id 列表 */
  slots: Record<string, string[]>;
  behavior: FigureBehavior;
  foods: FigureFood[];
}

/** 主进程 figures.list() / get() 的一项。 */
export interface FigureInfo {
  id: string;
  name: string;
  version: string;
  builtin: boolean;
  figure: Figure;
  /** 文件的基础地址：内置 './figures/<id>/'，用户角色 'elf-figure://figures/<id>/' */
  baseUrl: string;
}

export interface InventoryFood {
  id: string;
  name: string;
  unit: string;
  emoji: string;
  /** 还没打开的整份 */
  units: number;
  /** 已经打开、还能喂的次数 */
  servings: number;
  fed: number;
  earned: number;
}

/** 当前角色的食物库存（figure-food.cjs snapshot）。 */
export interface Inventory {
  figureId: string;
  foods: InventoryFood[];
}

/** 一次奖励发放的食物。 */
export interface RewardGrant {
  foodId: string;
  units: number;
}

/** electron/figure-slots.json 的形状。 */
export interface SlotDef {
  id: string;
  group: string;
  name: string;
  hint: string;
  /** 这个情境没有映射时依次试的情境（每一个再按自己的 fallback 往下找） */
  fallback: string[];
  /** 醒着的情境：回退时不能用睡觉的动作 */
  awake: boolean;
}

export interface SlotRegistry {
  groups: { id: string; name: string }[];
  slots: SlotDef[];
}

export const DEFAULT_FIGURE_SIZE = 190;

/** 动作存在并且至少有一个文件。 */
export function hasActionFile(fig: Figure, id: string): boolean {
  const a = Object.hasOwn(fig.actions, id) ? fig.actions[id] : undefined;
  return !!(a && (a.files.l || a.files.r));
}

/** 在 ids 里随机挑一个存在且有文件的动作；一个都没有时为 null。 */
export function pickAction(fig: Figure, ids: readonly string[], rand: () => number = Math.random): string | null {
  const usable = ids.filter((id) => hasActionFile(fig, id));
  if (!usable.length) return null;
  const i = Math.min(usable.length - 1, Math.max(0, Math.floor(rand() * usable.length)));
  return usable[i];
}

function slotDef(registry: SlotRegistry, slot: string): SlotDef | undefined {
  return registry.slots.find((s) => s.id === slot);
}

/** 情境 → 动作：先用情境自己的列表，再按 fallback 链（深度优先，每个情境只试一次）。 */
function resolveChain(
  fig: Figure,
  slot: string,
  registry: SlotRegistry,
  rand: () => number,
  exclude: ReadonlySet<string>,
  seen: Set<string>,
): string | null {
  if (seen.has(slot)) return null;
  seen.add(slot);
  const own = (Object.hasOwn(fig.slots, slot) ? fig.slots[slot] : []).filter((id) => !exclude.has(id));
  const hit = pickAction(fig, own, rand);
  if (hit) return hit;
  for (const next of slotDef(registry, slot)?.fallback ?? []) {
    const found = resolveChain(fig, next, registry, rand, exclude, seen);
    if (found) return found;
  }
  return null;
}

/** 某个情境该播的动作（情境列表，然后 fallback 链）；都没有时为 null。 */
export function resolveSlot(
  fig: Figure,
  slot: string,
  registry: SlotRegistry,
  rand: () => number = Math.random,
): string | null {
  return resolveChain(fig, slot, registry, rand, new Set(), new Set());
}

/**
 * 醒着的情境没有动作时的回退：依次 sit / fidget / teasewatch，不用映射在睡觉情境里的动作。
 * 都没有时为 null（调用方用「调皮」动作 + CSS 动效凑）。
 */
export function awakeFallback(fig: Figure, registry: SlotRegistry, rand: () => number = Math.random): string | null {
  const sleepy = new Set<string>();
  for (const def of registry.slots) {
    if (def.awake) continue;
    for (const id of Object.hasOwn(fig.slots, def.id) ? fig.slots[def.id] : []) sleepy.add(id);
  }
  for (const slot of ['sit', 'fidget', 'teasewatch']) {
    const found = resolveChain(fig, slot, registry, rand, sleepy, new Set());
    if (found) return found;
  }
  return null;
}

/**
 * 动作的文件地址：优先对应朝向的文件，只有另一侧时镜像使用（mirrored = true）。
 * 动作不存在或没有文件时为 null。
 */
export function actionSource(
  info: FigureInfo,
  actionId: string,
  facingRight: boolean,
): { url: string; mirrored: boolean } | null {
  const a = Object.hasOwn(info.figure.actions, actionId) ? info.figure.actions[actionId] : undefined;
  if (!a) return null;
  const want = facingRight ? a.files.r : a.files.l;
  const other = facingRight ? a.files.l : a.files.r;
  const file = want || other;
  if (!file) return null;
  return { url: info.baseUrl + encodeURIComponent(file), mirrored: !want };
}

/** "HH:mm" → 当天的分钟数。 */
function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** now 是否在 [from, to) 里；可以跨午夜。from === to 表示全天。 */
export function inTimeRange(from: string, to: string, now: Date): boolean {
  const start = toMinutes(from);
  const end = toMinutes(to);
  const t = now.getHours() * 60 + now.getMinutes();
  if (start === end) return true;
  return start < end ? t >= start && t < end : t >= start || t < end;
}

export interface AmbientContext {
  focus: boolean;
  paused: boolean;
  onBreak: boolean;
  now: Date;
}

/**
 * 没有临时动作时该播的动作：专注（暂停为空 = 专注）、休息（为空 = 闲置）、
 * 闲置（先看时间段规则）。列表都用不了时回到闲置，再不行用第一个动作。
 */
export function ambientAction(fig: Figure, ctx: AmbientContext, rand: () => number = Math.random): string {
  const b = fig.behavior;
  const idle = (): string | null => {
    for (const rule of b.schedule) {
      if (!inTimeRange(rule.from, rule.to, ctx.now)) continue;
      const hit = pickAction(fig, rule.actions, rand);
      if (hit) return hit;
    }
    return pickAction(fig, b.idle, rand);
  };
  let found: string | null;
  if (ctx.focus) found = (ctx.paused ? pickAction(fig, b.paused, rand) : null) ?? pickAction(fig, b.focus, rand);
  else if (ctx.onBreak) found = pickAction(fig, b.break, rand);
  else found = null;
  return found ?? idle() ?? Object.keys(fig.actions).find((id) => hasActionFile(fig, id)) ?? Object.keys(fig.actions)[0] ?? '';
}

/** 动作的显示大小（没单独设置就用角色的 size）。 */
export function actionSize(fig: Figure, id: string): number {
  const a = Object.hasOwn(fig.actions, id) ? fig.actions[id] : undefined;
  return a?.size ?? fig.size ?? DEFAULT_FIGURE_SIZE;
}

/** 角色最大的显示大小（决定宠物窗口多大）。 */
export function maxFigureSize(fig: Figure): number {
  return Math.max(
    fig.size ?? DEFAULT_FIGURE_SIZE,
    ...Object.values(fig.actions).map((a) => a.size ?? 0),
  );
}

export function actionMotion(fig: Figure, id: string): Motion {
  const a = Object.hasOwn(fig.actions, id) ? fig.actions[id] : undefined;
  return a?.motion ?? 'none';
}

/**
 * 哪些地方用到了这个动作（删除前提示用）：
 * 「情境：走路」「行为：闲置|专注|暂停|休息|庆祝|随机|时间段」「食物：披萨 · 吃|吃完」。
 */
export function actionRefs(fig: Figure, actionId: string, registry: SlotRegistry): string[] {
  const refs: string[] = [];
  const known = new Set(registry.slots.map((s) => s.id));
  for (const def of registry.slots) {
    if ((Object.hasOwn(fig.slots, def.id) ? fig.slots[def.id] : []).includes(actionId)) refs.push('情境：' + def.name);
  }
  for (const [slot, ids] of Object.entries(fig.slots)) {
    if (!known.has(slot) && ids.includes(actionId)) refs.push('情境：' + slot);
  }
  const b = fig.behavior;
  const behaviorUses: [string, boolean][] = [
    ['闲置', b.idle.includes(actionId)],
    ['专注', b.focus.includes(actionId)],
    ['暂停', b.paused.includes(actionId)],
    ['休息', b.break.includes(actionId)],
    ['庆祝', b.celebrate.actions.includes(actionId)],
    ['随机', b.random.some((r) => r.actions.includes(actionId))],
    ['时间段', b.schedule.some((r) => r.actions.includes(actionId))],
  ];
  for (const [name, used] of behaviorUses) if (used) refs.push('行为：' + name);
  for (const food of fig.foods) {
    if (food.eat.includes(actionId)) refs.push(`食物：${food.name} · 吃`);
    if (food.done.includes(actionId)) refs.push(`食物：${food.name} · 吃完`);
  }
  return refs;
}

// ---------- 设置页（#/figures）用到的数据 ----------

export const MIN_FIGURE_SIZE = 60;
export const MAX_FIGURE_SIZE = 400;

/** CSS 动效的中文名（顺序 = 下拉框顺序）。 */
export const MOTION_LABELS: Record<Motion, string> = {
  none: '不加动效',
  breathe: '呼吸起伏',
  bob: '上下轻摆',
  cheer: '左右欢呼',
  hop: '蹦跳',
};

/** 奖励时机的中文说明（和主进程 main.cjs 的 TRIGGER_LABELS 一致）。 */
export const TRIGGER_LABELS: Record<RewardTrigger, string> = {
  pomodoro: '番茄钟倒计时走完并写下工作记录',
  task: '完成一个任务',
  sprint: '结束一个 Sprint',
};

const ITEM_ID_RE = /^[A-Za-z0-9_-]{1,32}$/;

/**
 * 新动作 / 新食物的 id（[A-Za-z0-9_-]{1,32}）：名字本身合法就用名字，否则用 prefix 加序号；
 * 不和 taken 里的重复。
 */
export function newItemId(name: string, prefix: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const slug = name.trim().replace(/\s+/g, '-');
  if (ITEM_ID_RE.test(slug) && !used.has(slug) && !['__proto__', 'constructor', 'prototype'].includes(slug)) return slug;
  for (let n = 1; ; n++) {
    const id = `${prefix}${n}`;
    if (!used.has(id)) return id;
  }
}
