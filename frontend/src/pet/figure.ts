// 角色（figure）包的类型。形状和主进程 electron/figure-schema.cjs（cleanFigure）、
// electron/figures.cjs（info）、electron/figure-food.cjs（snapshot / award）产生的数据一致。
// 解析和挑动作的函数由后续任务加入。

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
