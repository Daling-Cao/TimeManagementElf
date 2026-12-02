/** 四个内置状态（内置主题都有这四个动画）。 */
export type PetVisualState = 'idle' | 'focus' | 'celebrate' | 'play';
/** 内置状态，或用户新增的状态（'s-xxxx'）。 */
export type PetStateId = string;
/** 叠加在动画上的 CSS 动作。 */
export type PetMotion = 'none' | 'breathe' | 'bob' | 'cheer' | 'hop';

/** 什么时候显示哪个状态。 */
export interface PetBehavior {
  idle: PetStateId;
  focus: PetStateId;
  /** '' = 和专注一样 */
  paused: PetStateId;
  /** '' = 和闲置一样 */
  break: PetStateId;
  celebrate: { state: PetStateId; seconds: number };
  /** 闲置时随机出现 */
  random: { state: PetStateId; minMinutes: number; maxMinutes: number; seconds: number }[];
  /** 闲置时按时间段（HH:mm，可跨午夜）替换闲置状态 */
  schedule: { from: string; to: string; state: PetStateId }[];
}

export interface PetCustomState {
  id: PetStateId;
  name: string;
}

export interface PetThemeInfo {
  id: string;
  name: string;
}

/** 猫条 / 猫粮库存（主进程 userData/cat-food.json）。 */
export interface FoodInventory {
  /** 猫条（根） */
  treats: number;
  /** 猫粮还能喂几次（一小包 = 2 次） */
  servings: number;
  /** 猫粮折合包数（向上取整） */
  packs: number;
  fedTreats: number;
  fedMeals: number;
  treatsEarned: number;
  packsEarned: number;
}

export type FoodKind = 'treat' | 'kibble';

/** 自由活动引擎（主进程）发来的动作：贴着什么、朝哪、是否在走/跳。 */
export interface PetMotionMessage {
  type: 'motion';
  mode: 'off' | 'surface' | 'jump' | 'free' | 'tease' | 'drag' | 'commute';
  /** 多段动作当前播到哪一段（起跳 / 空中 / 落地 / 扑前蓄力 …），'' = 不在多段动作里 */
  phase: '' | 'jumpstart' | 'jumpair' | 'jumpland' | 'pouncestart' | 'pounceair' | 'pounceland';
  /** 停下来时随机做的小动作 */
  fidget: '' | 'sit' | 'lick' | 'stretch' | 'sleep';
  /** 身体旋转角：0 站在地面/窗口顶上，90/270 贴着侧面，180 倒挂 */
  rot: 0 | 90 | 180 | 270;
  /** 是否朝右（素材默认朝左） */
  flip: boolean;
  walking: boolean;
  running: boolean;
  airborne: boolean;
  /** 逗猫时正在扑玩具 */
  pounce: boolean;
  /** 逗猫时的玩法：追 / 准备扑 / 坐着拨弄 */
  tease?: '' | 'chase' | 'crouch' | 'paw';
  /** 猫中心相对窗口中心的偏移（窗口不跨显示器，贴边时由页面把猫挪回去） */
  ox?: number;
  oy?: number;
}

export type PetStateMessage =
  | PetMotionMessage
  | { type: 'toast'; text: string }
  | { type: 'feed'; kind: FoodKind; inventory: FoodInventory }
  | { type: 'reward'; kind: FoodKind; inventory: FoodInventory }
  | { type: 'focus'; active: boolean; title?: string }
  | { type: 'celebrate' }
  | { type: 'preview'; state: PetStateId }
  | { type: 'preview-action'; action: string }
  | { type: 'activity'; paused: boolean; onBreak: boolean }
  | { type: 'theme'; id: string }
  | { type: 'scale'; scale: number }
  | { type: 'themes-changed' };

/** 用户自定义主题（主进程 userData/pet-themes 里保存）。 */
export interface CustomPetTheme {
  id: string;
  name: string;
  kind: 'custom';
  /** 没有上传的状态沿用这个内置主题。 */
  base: string;
  pixelated: boolean;
  /** 默认显示大小（px）。 */
  size: number;
  /** state -> 可直接加载的 URL（elf-theme://...）。 */
  files: Record<PetStateId, string>;
  /** state -> 单独的显示大小（覆盖 size）。 */
  sizes: Record<PetStateId, number>;
  motions: Record<PetStateId, PetMotion>;
  customStates: PetCustomState[];
  behavior: PetBehavior;
  updatedAt: number;
}

export interface CustomPetThemePatch {
  name?: string;
  base?: string;
  pixelated?: boolean;
  size?: number;
  sizes?: Record<PetStateId, number>;
  motions?: Record<PetStateId, PetMotion>;
  /** 不带 id 的项会新建状态；列表里没有的旧状态会被删除（连同文件）。 */
  customStates?: { id?: string; name: string }[];
  behavior?: PetBehavior;
}

export type PetThemeResult<T> = { ok: true; result: T } | { ok: false; error: string };

export interface PetThemesAPI {
  list: () => Promise<CustomPetTheme[]>;
  getSelected: () => Promise<string>;
  create: (input: { name?: string; base?: string; pixelated?: boolean }) => Promise<PetThemeResult<CustomPetTheme>>;
  update: (id: string, patch: CustomPetThemePatch) => Promise<PetThemeResult<CustomPetTheme>>;
  setStateFile: (id: string, state: PetStateId, data: Uint8Array) => Promise<PetThemeResult<CustomPetTheme>>;
  clearStateFile: (id: string, state: PetStateId) => Promise<PetThemeResult<CustomPetTheme>>;
  remove: (id: string) => Promise<PetThemeResult<boolean>>;
  /** 让桌面小猫切换到这个主题（并记住）。 */
  select: (id: string) => void;
  /** 让桌面小猫立刻播放某个状态。 */
  preview: (state: PetStateId) => void;
  openFolder: () => void;
  /** (main window) 小猫当前主题变了（包括右键菜单切换）；返回取消订阅函数。 */
  onSelectedChanged: (cb: (id: string) => void) => () => void;
}

export interface PetAPI {
  /** Toggle the main app window (show/hide). */
  toggleMain: () => void;
  /** Move the pet window to absolute screen coordinates. */
  move: (x: number, y: number) => void;
  /** Ask the main process to pop up the pet context menu. */
  contextMenu: () => void;
  /** Quit the whole application. */
  quit: () => void;
  /** (main window) Tell the pet whether a focus timer is running (and the task title). */
  setFocus: (active: boolean, title?: string) => void;
  /** (main window) Tell the pet a focus session just completed. */
  celebrate: () => void;
  /** (main window) 番茄钟是否暂停、是否在休息。 */
  setActivity: (paused: boolean, onBreak: boolean) => void;
  /** (pet window) 按主题大小调整小猫窗口（保持底部中点不动）。 */
  resize: (width: number, height: number) => void;
  /** (pet window) 拖拽开始/结束：拖拽时自由活动让位，松手后吸附到最近的表面。 */
  dragging: (active: boolean) => void;
  /** (pet window) 小猫当前显示大小（px），用于把脚底贴到边缘上。 */
  setCatSize: (px: number) => void;
  /** (main window) 发放喂猫奖励；同一个 key 只会奖励一次。 */
  awardFood: (kind: FoodKind, key: string) => void;
  /** 当前猫条 / 猫粮库存。 */
  getFood: () => Promise<FoodInventory>;
  /** (pet window) Report available themes + current selection for the menu. */
  reportThemes: (payload: {
    themes: PetThemeInfo[];
    selectedId: string;
    /** 整体缩放（1 = 100%） */
    scale?: number;
    /** 当前主题的全部状态（「预览动作」菜单） */
    states: { id: PetStateId; name: string }[];
  }) => void;
  /** (pet window) Subscribe to state messages; returns an unsubscribe fn. */
  onState: (cb: (data: PetStateMessage) => void) => () => void;
}

export interface ToyConfig {
  toy?: 'butterfly' | 'feather' | 'laser' | 'yarn' | 'mouse' | 'custom';
  /** toy = 'custom' 时：图片/动画的 data URL */
  customUrl?: string;
}

export interface ToyAPI {
  onConfig: (cb: (config: ToyConfig) => void) => () => void;
}

export interface DesktopDataAPI {
  load: () => Promise<{
    tasks: unknown[] | null;
    history: unknown[] | null;
    /** settings.json：{ localStorage 键: JSON 值 }，没有这个文件时为 null。 */
    settings: Record<string, unknown> | null;
    dataRoot: string;
  }>;
  saveTasks: (tasks: unknown[]) => Promise<{ date: string; taskCount: number }>;
  saveHistory: (
    history: unknown[],
  ) => Promise<{ historyCount: number; dayCount: number }>;
  saveSettings: (settings: Record<string, unknown>) => Promise<{ settingKeys: string[] }>;
  getRoot: () => Promise<string>;
  onRootChanged: (
    cb: (payload: { dataRoot: string }) => void,
  ) => () => void;
}

export interface DialogAPI {
  /** Main-process confirm box; returns true when the user clicks 确定. */
  confirm: (message: string) => boolean;
  /** Main-process info box. */
  alert: (message: string) => void;
}

export interface AppAPI {
  /** Show and focus the main window (e.g. for the daily planner or break end). */
  showMain: () => void;
  /** Hide the main window (e.g. after a planner that popped up on its own is closed). */
  hideMain: () => void;
  /** Whether the main window is currently visible (sync). */
  isMainVisible: () => boolean;
  /** Pet context menu asks the main window to show a page (HashRouter path). */
  onNavigate: (cb: (route: string) => void) => () => void;
  /** Main process hints that a new day may have started (resume / unlock / tick). */
  onPlanCheck: (cb: (payload: { reason?: string }) => void) => () => void;
  /** Main process asks to open the task search (pet menu "搜索任务"). */
  onSearchOpen: (cb: () => void) => () => void;
  /** Main process asks to open the daily planner (pet menu "规划今天"). */
  onPlanOpen: (cb: () => void) => () => void;
  /** 小猫跑到屏幕右下角（上班）了，番茄钟从这时开始倒计时 */
  onPetAtWork?: (cb: () => void) => () => void;
}

export type AiFormat = 'openai' | 'anthropic';

export interface AiPublicConfig {
  format: AiFormat;
  baseURL: string;
  model: string;
  hasKey: boolean;
  configured: boolean;
  encryptionAvailable: boolean;
}

export interface AiConfigInput {
  format: AiFormat;
  baseURL: string;
  model: string;
  /** undefined = keep the saved key; '' = remove it. */
  apiKey?: string;
}

export interface AiAPI {
  getConfig: () => Promise<AiPublicConfig>;
  setConfig: (
    config: AiConfigInput,
  ) => Promise<{ ok: true; config: AiPublicConfig } | { ok: false; error: string }>;
  complete: (request: {
    system: string;
    user: string;
    jsonSchema?: Record<string, unknown>;
  }) => Promise<{ ok: true; text: string } | { ok: false; error: string }>;
}

export interface CalendarAPI {
  /** 主进程下载订阅日历（ICS 链接，支持 webcal://）。 */
  fetchIcs: (url: string) => Promise<{ ok: true; text: string } | { ok: false; error: string }>;
}

/** 本机经典版 Outlook 的一条日历条目（Outlook COM 原样字段）。 */
export interface OutlookEvent {
  id: string;
  subject: string;
  /** 本地时间 'YYYY-MM-DDTHH:mm:ss' */
  start: string;
  end: string;
  allDay: boolean;
  /** OlBusyStatus: 0 free, 1 tentative, 2 busy, 3 out of office, 4 working elsewhere */
  busy: number;
  /** OlResponseStatus: 0 none, 1 organizer, 2 tentative, 3 accepted, 4 declined, 5 not responded */
  response: number;
  /** OlMeetingStatus: 5 / 7 = canceled */
  meetingStatus: number;
}

export interface OutlookAPI {
  /** 读取 [startKey, endKey]（含两端，YYYY-MM-DD）之间的日历条目，最多 62 天。 */
  getEvents: (startKey: string, endKey: string) => Promise<{ ok: true; events: OutlookEvent[] } | { ok: false; error: string }>;
}

declare global {
  interface Window {
    calendarAPI?: CalendarAPI;
    outlookAPI?: OutlookAPI;
    aiAPI?: AiAPI;
    appAPI?: AppAPI;
    petAPI?: PetAPI;
    toyAPI?: ToyAPI;
    petThemesAPI?: PetThemesAPI;
    dataAPI?: DesktopDataAPI;
    dialogAPI?: DialogAPI;
  }
}

export {};
