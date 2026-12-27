import type { Figure, FigureInfo, Inventory, RewardGrant, RewardTrigger } from './figure';

/** 自由活动引擎（主进程）发来的动作：贴着什么、朝哪、是否在走/跳。 */
export interface PetMotionMessage {
  type: 'motion';
  mode: 'off' | 'surface' | 'jump' | 'free' | 'tease' | 'drag' | 'commute';
  /** 多段动作当前播到哪一段（起跳 / 空中 / 落地 / 扑前蓄力 …），'' = 不在多段动作里 */
  phase: '' | 'jumpstart' | 'jumpair' | 'jumpland' | 'pouncestart' | 'pounceair' | 'pounceland';
  /** 停下来时随机做的小动作 */
  fidget: '' | 'sit' | 'fidget' | 'sleep';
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
  /** 当前角色（启动时、切换或角色内容变了时） */
  | { type: 'figure'; info: FigureInfo }
  /** 已安装角色列表变了 */
  | { type: 'figures-changed' }
  | { type: 'feed'; foodId: string; inventory: Inventory }
  | { type: 'reward'; granted: RewardGrant[]; inventory: Inventory }
  | { type: 'focus'; active: boolean; title?: string }
  | { type: 'celebrate' }
  /** 「预览动作」：当前角色的动作 id，或情境 id */
  | { type: 'preview'; kind: 'action' | 'slot'; id: string }
  | { type: 'activity'; paused: boolean; onBreak: boolean }
  | { type: 'scale'; scale: number };

export type FigureResult<T> = { ok: true; result: T } | { ok: false; error: string };

/** 新建 / 修改角色时可以带的字段（主进程清洗后写回 figure.json）。 */
export type FigurePatch = Partial<Omit<Figure, 'schemaVersion' | 'id'>>;

/** 角色包：设置页和宠物窗口都会用到。 */
export interface FiguresAPI {
  list: () => Promise<FigureInfo[]>;
  /** 当前选中的角色 id（不存在时已回退到 'cat'） */
  getSelected: () => Promise<string>;
  /** 切换到这个角色（主进程记住选择，写入 app-settings.json） */
  select: (id: string) => void;
  /** 复制一个角色成新的用户角色 */
  create: (input: { copyFrom: string; name?: string }) => Promise<FigureResult<FigureInfo>>;
  update: (id: string, patch: FigurePatch) => Promise<FigureResult<FigureInfo>>;
  /** data：页面读取的文件内容；ext：gif / png / webp / jpg */
  setActionFile: (id: string, actionId: string, side: 'l' | 'r', data: Uint8Array, ext: string) => Promise<FigureResult<FigureInfo>>;
  clearActionFile: (id: string, actionId: string, side: 'l' | 'r') => Promise<FigureResult<FigureInfo>>;
  setFoodIcon: (id: string, foodId: string, data: Uint8Array, ext: string) => Promise<FigureResult<FigureInfo>>;
  remove: (id: string) => Promise<FigureResult<boolean>>;
  /** 主进程打开文件选择框并安装；取消或失败（错误以提示显示）时为 null */
  importZip: () => Promise<FigureInfo | null>;
  /** 主进程打开保存框导出 zip；返回保存的路径，取消或失败时为 null */
  exportZip: (id: string) => Promise<string | null>;
  /** 打开角色文件夹（不给 id 时打开 figures/ 根目录） */
  openFolder: (id?: string) => void;
  /** 让桌面宠物立刻播放当前角色的某个动作（或情境） */
  preview: (actionOrSlot: string) => void;
  /** 桌面上的整体缩放（1 = 100%）。 */
  getScale: () => Promise<number>;
  setScale: (scale: number) => void;
  /** 当前角色的食物库存 */
  getInventory: () => Promise<Inventory>;
  /** 角色列表或内容变了；返回取消订阅函数 */
  onChanged: (cb: () => void) => () => void;
  /** 当前选中的角色变了（菜单切换、删除后回退…）；返回取消订阅函数 */
  onSelectedChanged: (cb: (id: string) => void) => () => void;
}

export interface PetAPI {
  /** Toggle the main app window (show/hide). */
  toggleMain: () => void;
  /** Move the pet window to absolute screen coordinates. */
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
  /** (main window) 发放奖励：trigger 是时机，同一个 key 全局只奖励一次（只发给当前角色）。 */
  award: (trigger: RewardTrigger, key: string) => void;
  /** 当前角色的食物库存。 */
  getFood: () => Promise<Inventory>;
  /** (pet window) 启动时上报一次旧的 localStorage['pet-theme']，主进程据此迁移旧库存 / 选中角色。 */
  reportLegacyTheme: (themeId: string) => void;
  /** (pet window) 上报整体缩放（1 = 100%），用于右键菜单「大小」的勾选。 */
  reportScale: (scale: number) => void;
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
  /** 来自收件箱里没处理的会议邮件：'new' = 没答复的邀请（日历里还没有），'canceled' = 取消邮件把它取消了 */
  invite?: 'new' | 'canceled';
}

export interface OutlookAPI {
  /** 读取 [startKey, endKey]（含两端，YYYY-MM-DD）之间的日历条目，最多 62 天。 */
  getEvents: (
    startKey: string,
    endKey: string,
  ) => Promise<
    | {
        ok: true;
        events: OutlookEvent[];
        /** 没答复、日历里也没有的周期会议邀请的标题（没法展开，不计入） */
        unresolvedInvites?: string[];
        /** false：经典版 Outlook 没连上服务器，日历可能是旧的 */
        connected?: boolean;
      }
    | { ok: false; error: string }
  >;
}

declare global {
  interface Window {
    calendarAPI?: CalendarAPI;
    outlookAPI?: OutlookAPI;
    aiAPI?: AiAPI;
    appAPI?: AppAPI;
    petAPI?: PetAPI;
    toyAPI?: ToyAPI;
    figuresAPI?: FiguresAPI;
    dataAPI?: DesktopDataAPI;
    dialogAPI?: DialogAPI;
  }
}

export {};
