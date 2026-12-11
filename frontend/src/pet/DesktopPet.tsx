import { useCallback, useEffect, useRef, useState } from 'react';
import PetView from './PetView';
import slotsData from '../../electron/figure-slots.json';
import {
  actionMotion,
  actionSize,
  actionSource,
  ambientAction,
  awakeFallback,
  hasActionFile,
  maxFigureSize,
  pickAction,
  resolveSlot,
} from './figure';
import type { Figure, FigureBehavior, FigureFood, FigureInfo, Inventory, SlotRegistry } from './figure';
import { loadPetScale, savePetScale } from './scale';
import type { PetMotionMessage } from './petAPI';

// 旧的主题选择，在任何 effect 写 localStorage 之前（模块加载时）读一次，原样上报给主进程
// 用来迁移旧库存 / 选中角色。
const LEGACY_THEME_AT_LOAD: string = (() => {
  try {
    return localStorage.getItem('pet-theme') ?? '';
  } catch {
    return '';
  }
})();

/** 情境列表（主进程和页面共用）。 */
const REGISTRY = slotsData as SlotRegistry;

/** 主进程发来当前角色之前先显示内置 cat 的闲置动作。 */
const BOOT_INFO: FigureInfo = {
  id: 'cat',
  name: '',
  version: '',
  builtin: true,
  baseUrl: './figures/cat/',
  figure: {
    schemaVersion: 1,
    id: 'cat',
    name: '',
    version: '',
    author: '',
    description: '',
    pixelated: true,
    size: 190,
    texts: { noun: '小猫', feedMenu: '', teaseMenu: '' },
    actions: { idle: { name: '闲置', files: { l: 'idle.gif' }, motion: 'breathe' } },
    slots: {},
    behavior: {
      idle: ['idle'],
      focus: [],
      paused: [],
      break: [],
      celebrate: { actions: [], seconds: 6 },
      random: [],
      schedule: [],
    },
    foods: [],
  },
};

const DRAG_THRESHOLD = 4; // px of movement before it counts as a drag

// "fast" mode (add ?fast to the pet URL) shortens the random cooldowns so the
// behaviour can be demoed without waiting half an hour.
const FAST = new URLSearchParams(window.location.search).has('fast');
const PREVIEW_SECONDS = 6;
const SATISFIED_SECONDS = 2.5;
// 多段动作的各段（预览这些情境时直接当作那一段）
const PHASE_SLOTS = ['jumpstart', 'jumpair', 'jumpland', 'pouncestart', 'pounceair', 'pounceland'];
const REST_SLOTS = ['sit', 'fidget', 'sleep'];

type TransientKind = 'celebrate' | 'random' | 'preview';
interface Transient {
  kind: TransientKind;
  /** 动作 id */
  action: string;
  /** index into behavior.random (for kind 'random') */
  rule?: number;
}

interface Activity {
  focus: boolean;
  title: string;
  paused: boolean;
  onBreak: boolean;
}

/** 正在吃：哪种食物、播哪个动作（null = 没有吃的动作，用醒着的动作 + 食物图标 + 咀嚼动效）。 */
interface Eating {
  food: FigureFood;
  action: string | null;
}

/** 贴墙/倒挂时旋转的角度要走最短路径（270° → 0° 不能倒转一大圈）。 */
function shortestAngle(prev: number, target: number): number {
  const diff = ((((target - prev) % 360) + 540) % 360) - 180;
  return prev + diff;
}

const TreatArt = () => (
  <svg viewBox="0 0 64 40" width="100%" height="100%">
    <path d="M4 22 C-2 20 0 12 8 14 C12 15 14 20 12 24Z" fill="#ffb27a" />
    <rect x="10" y="12" width="48" height="18" rx="5" fill="#ff7fa5" />
    <rect x="10" y="12" width="14" height="18" rx="4" fill="#ffd0e0" />
    <text x="40" y="25" fontSize="10" textAnchor="middle" fill="#fff" fontWeight="700">
      🐟
    </text>
  </svg>
);

const KibbleArt = () => (
  <svg viewBox="0 0 64 40" width="100%" height="100%">
    <g className="pet-kibble-pellets">
      <circle cx="20" cy="14" r="4" fill="#9a5b2e" />
      <circle cx="30" cy="10" r="4" fill="#b06f3a" />
      <circle cx="40" cy="14" r="4" fill="#9a5b2e" />
      <circle cx="26" cy="16" r="4" fill="#c58249" />
      <circle cx="36" cy="17" r="4" fill="#b06f3a" />
    </g>
    <path d="M6 20 H58 C58 32 50 38 32 38 C14 38 6 32 6 20Z" fill="#6bb6e8" />
    <rect x="6" y="18" width="52" height="5" rx="2.5" fill="#9bd0f2" />
  </svg>
);

/** 逗猫时坐着拨弄玩具的小爪子（主题没上传「坐着拨弄」动作时用）。 */
const PawArt = () => (
  <svg viewBox="0 0 32 32" width="100%" height="100%">
    <ellipse cx="16" cy="20" rx="9" ry="8" fill="#fff4e6" stroke="#5b4636" strokeWidth="1.6" />
    <ellipse cx="16" cy="21.5" rx="4.2" ry="3.4" fill="#ff9fb8" />
    <circle cx="9.5" cy="14" r="2" fill="#ff9fb8" />
    <circle cx="14" cy="11.5" r="2" fill="#ff9fb8" />
    <circle cx="18.5" cy="11.5" r="2" fill="#ff9fb8" />
    <circle cx="23" cy="14" r="2" fill="#ff9fb8" />
  </svg>
);

function randomDelayMs(minMinutes: number, maxMinutes: number): number {
  if (FAST) return 12_000 + Math.random() * 8_000;
  const min = minMinutes * 60_000;
  const max = Math.max(min, maxMinutes * 60_000);
  return min + Math.random() * (max - min);
}

/** 食物图标：内置猫的猫条 / 猫粮用矢量图，其他用角色包里的图标，再不行用 emoji。 */
function FoodArt({ food, baseUrl, size }: { food: FigureFood; baseUrl: string; size: number }) {
  if (food.builtinArt === 'treat') return <TreatArt />;
  if (food.builtinArt === 'kibble') return <KibbleArt />;
  if (food.icon) {
    return (
      <img
        className="pet-food-icon"
        src={baseUrl + encodeURIComponent(food.icon)}
        alt={food.name}
        draggable={false}
      />
    );
  }
  return (
    <span className="pet-food-emoji" style={{ fontSize: Math.round(size * 0.22) }}>
      {food.emoji}
    </span>
  );
}

/** 奖励提示：「获得 1 根猫条 🐟」。 */
function rewardText(fig: Figure, granted: { foodId: string; units: number }[]): string {
  return granted
    .map((g) => {
      const f = fig.foods.find((x) => x.id === g.foodId);
      if (!f) return '';
      const servings = g.units * f.servingsPerUnit;
      return `获得 ${g.units} ${f.unit}${f.name} ${f.emoji}` + (f.servingsPerUnit > 1 ? ` 够吃 ${servings} 次` : '');
    })
    .filter(Boolean)
    .join('，');
}

const DesktopPet = () => {
  const [hovered, setHovered] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [activity, setActivity] = useState<Activity>({
    focus: false,
    title: '',
    paused: false,
    onBreak: false,
  });
  const [transient, setTransient] = useState<Transient | null>(null);
  // 「预览动作」菜单里选的情境（走路 / 跳跃 / 小动作 / 吃完满足 …）：假装正处在这个情境里
  const [previewSlot, setPreviewSlot] = useState<string | null>(null);
  const previewTimer = useRef<number | undefined>(undefined);
  const [now, setNow] = useState(() => new Date());
  // 自由活动引擎（主进程）发来的动作
  const [motion, setMotion] = useState<PetMotionMessage | null>(null);
  const angle = useRef(0);
  // 猫在窗口里被平移了多少（窗口被限制在一块屏里时，见 pet-roam.cjs place()），拖拽要用
  const catShift = useRef({ x: 0, y: 0 });
  const [toast, setToast] = useState('');
  const toastTimer = useRef<number | undefined>(undefined);
  const [eating, setEating] = useState<Eating | null>(null);
  const eatingTimer = useRef<number | undefined>(undefined);
  const [heartsKey, setHeartsKey] = useState(0);
  // 吃完后的满足动作（舔嘴、冒爱心）持续一小会儿；action = food.done 里挑的动作
  const [satisfied, setSatisfied] = useState<{ action: string | null } | null>(null);
  const satisfiedTimer = useRef<number | undefined>(undefined);
  const [food, setFood] = useState<Inventory | null>(null);
  // 当前角色（主进程发来）；null = 还没收到，先显示内置 cat
  const [figureInfo, setFigureInfo] = useState<FigureInfo | null>(null);
  const [brokenUrls, setBrokenUrls] = useState<ReadonlySet<string>>(() => new Set());
  const info = figureInfo ?? BOOT_INFO;
  const fig = info.figure;
  const behavior = fig.behavior;
  const [scale, setScale] = useState<number>(() => loadPetScale());

  const teasing = motion?.mode === 'tease';
  const rot = motion?.rot ?? 0;

  // 当前角色：主进程在页面加载完时发 {type:'figure'}；万一那时还没订阅上，就主动问一次。
  useEffect(() => {
    const api = window.figuresAPI;
    if (!api) return;
    Promise.all([api.getSelected(), api.list()])
      .then(([id, list]) => {
        const found = list.find((f) => f.id === id);
        if (found) setFigureInfo((prev) => prev ?? found);
      })
      .catch(() => undefined);
  }, []);

  // 当前角色的食物库存（悬停气泡里显示）
  const reloadFood = useCallback(() => {
    window.petAPI
      ?.getFood()
      .then(setFood)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    reloadFood();
  }, [reloadFood]);

  const showToast = useCallback((text: string, seconds = 3.6) => {
    window.clearTimeout(toastTimer.current);
    setToast(text);
    toastTimer.current = window.setTimeout(() => setToast(''), seconds * 1000);
  }, []);

  // 主进程迁移旧库存 / 选中角色要用到旧的主题选择：启动时上报一次。
  useEffect(() => {
    window.petAPI?.reportLegacyTheme(LEGACY_THEME_AT_LOAD);
  }, []);

  // 右键菜单「大小」的勾选
  useEffect(() => {
    window.petAPI?.reportScale(scale);
  }, [scale]);

  // ---- window size follows the figure's largest action ---------------------
  const maxSize = Math.round(maxFigureSize(fig) * scale);
  useEffect(() => {
    window.petAPI?.resize(Math.max(160, maxSize + 50), maxSize + 50);
  }, [maxSize]);

  // ---- clock for time-of-day rules ----------------------------------------
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), FAST ? 5_000 : 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // ---- transient actions (celebrate / random / preview) --------------------
  const transientTimer = useRef<number | undefined>(undefined);
  const nextRandomAt = useRef<number[]>([]);

  const scheduleRandom = useCallback((rules: FigureBehavior['random'], only?: number) => {
    const at = Date.now();
    rules.forEach((rule, i) => {
      if (only === undefined || only === i) {
        nextRandomAt.current[i] = at + randomDelayMs(rule.minMinutes, rule.maxMinutes);
      }
    });
    nextRandomAt.current.length = rules.length;
  }, []);

  const playTransient = useCallback(
    (next: Transient, seconds: number, onEnd?: () => void) => {
      window.clearTimeout(transientTimer.current);
      window.clearTimeout(previewTimer.current);
      setPreviewSlot(null);
      setTransient(next);
      transientTimer.current = window.setTimeout(() => {
        setTransient(null);
        onEnd?.();
      }, seconds * 1000);
    },
    [],
  );

  const stopTransient = useCallback(() => {
    window.clearTimeout(transientTimer.current);
    setTransient(null);
  }, []);

  // Re-plan random appearances whenever the figure's random rules change.
  const randomKey = JSON.stringify(behavior.random);
  useEffect(() => {
    scheduleRandom(behavior.random);
    // randomKey 代表 behavior.random 的内容
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [randomKey, scheduleRandom]);

  // Latest values for the interval / IPC callbacks below.
  const live = useRef({ fig, activity, transient, now });
  live.current = { fig, activity, transient, now };

  // Randomly do something while idle (never more often than each rule's gap).
  useEffect(() => {
    const tick = window.setInterval(
      () => {
        const { fig: f, activity: a, transient: tr } = live.current;
        if (a.focus || a.onBreak || tr) return;
        const rules = f.behavior.random;
        const due = rules.findIndex(
          (rule, i) => pickAction(f, rule.actions) !== null && Date.now() >= (nextRandomAt.current[i] ?? Infinity),
        );
        if (due < 0) return;
        const rule = rules[due];
        const action = pickAction(f, rule.actions);
        if (!action) return;
        playTransient({ kind: 'random', action, rule: due }, rule.seconds, () =>
          scheduleRandom(live.current.fig.behavior.random, due),
        );
      },
      FAST ? 1_000 : 20_000,
    );
    return () => window.clearInterval(tick);
  }, [playTransient, scheduleRandom]);

  // ---- messages from the main process --------------------------------------
  useEffect(() => {
    /** 庆祝：behavior.celebrate 里挑一个，没有就用当前的闲置动作。 */
    const celebrate = (seconds: number) => {
      const { fig: f, activity: a, now: n } = live.current;
      const action =
        pickAction(f, f.behavior.celebrate.actions) ??
        ambientAction(f, { focus: false, paused: false, onBreak: a.onBreak, now: n });
      playTransient({ kind: 'celebrate', action }, seconds);
    };

    const off = window.petAPI?.onState((data) => {
      const { fig: f } = live.current;
      if (data.type === 'motion') {
        angle.current = shortestAngle(angle.current, data.rot);
        catShift.current = { x: data.ox ?? 0, y: data.oy ?? 0 };
        setMotion(data);
      } else if (data.type === 'toast') {
        showToast(data.text);
      } else if (data.type === 'figure') {
        setFigureInfo(data.info);
        setBrokenUrls(new Set());
        stopTransient();
        // 库存是按角色分开的
        reloadFood();
      } else if (data.type === 'reward') {
        setFood(data.inventory);
        const text = rewardText(f, data.granted);
        if (text) showToast(text, 5);
        celebrate(4);
      } else if (data.type === 'feed') {
        setFood(data.inventory);
        const eaten = f.foods.find((x) => x.id === data.foodId);
        if (!eaten) return;
        window.clearTimeout(eatingTimer.current);
        window.clearTimeout(satisfiedTimer.current);
        setSatisfied(null);
        setEating({ food: eaten, action: pickAction(f, eaten.eat) });
        showToast(eaten.toastEat, eaten.eatSeconds);
        eatingTimer.current = window.setTimeout(() => {
          setEating(null);
          setHeartsKey((k) => k + 1);
          setSatisfied({ action: pickAction(live.current.fig, eaten.done) });
          satisfiedTimer.current = window.setTimeout(() => setSatisfied(null), SATISFIED_SECONDS * 1000);
          showToast(`${live.current.fig.texts.noun}吃饱啦 ❤`, 2.4);
        }, eaten.eatSeconds * 1000);
      } else if (data.type === 'focus') {
        setActivity((prev) => ({
          ...prev,
          focus: data.active,
          title: data.active ? (data.title ?? '') : prev.title,
          paused: data.active ? prev.paused : false,
        }));
        // 开始专注时打断正在播放的随机动作
        if (data.active && live.current.transient?.kind === 'random') stopTransient();
      } else if (data.type === 'activity') {
        setActivity((prev) => ({ ...prev, paused: data.paused, onBreak: data.onBreak }));
      } else if (data.type === 'scale') {
        setScale(data.scale);
        savePetScale(data.scale);
      } else if (data.type === 'celebrate') {
        celebrate(f.behavior.celebrate.seconds);
      } else if (data.type === 'preview') {
        if (data.kind === 'action') {
          playTransient({ kind: 'preview', action: data.id }, PREVIEW_SECONDS);
        } else {
          stopTransient();
          window.clearTimeout(previewTimer.current);
          setPreviewSlot(data.id);
          if (data.id === 'eatdone') setHeartsKey((k) => k + 1);
          previewTimer.current = window.setTimeout(() => setPreviewSlot(null), PREVIEW_SECONDS * 1000);
        }
      }
    });
    return () => {
      window.clearTimeout(transientTimer.current);
      window.clearTimeout(toastTimer.current);
      window.clearTimeout(eatingTimer.current);
      window.clearTimeout(satisfiedTimer.current);
      window.clearTimeout(previewTimer.current);
      off?.();
    };
  }, [playTransient, stopTransient, showToast, reloadFood]);

  // ---- drag + click --------------------------------------------------------
  const grab = useRef({
    offsetX: 0,
    offsetY: 0,
    startX: 0,
    startY: 0,
    moved: false,
  });

  const handleMouseMove = useCallback((e: MouseEvent) => {
    const { offsetX, offsetY, startX, startY } = grab.current;
    if (
      !grab.current.moved &&
      (Math.abs(e.screenX - startX) > DRAG_THRESHOLD ||
        Math.abs(e.screenY - startY) > DRAG_THRESHOLD)
    ) {
      grab.current.moved = true;
      // 先告诉主进程“开始拖了”，自由活动引擎才会让出窗口位置
      window.petAPI?.dragging(true);
    }
    if (grab.current.moved) window.petAPI?.move(e.screenX - offsetX, e.screenY - offsetY);
  }, []);

  const handleMouseUp = useCallback(() => {
    window.removeEventListener('mousemove', handleMouseMove);
    window.removeEventListener('mouseup', handleMouseUp);
    setDragging(false);
    if (grab.current.moved) {
      // 松手：小猫吸附到最近的窗口边缘 / 屏幕边缘
      window.petAPI?.dragging(false);
    } else {
      window.petAPI?.toggleMain();
    }
  }, [handleMouseMove]);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (e.button !== 0) return;
      // 一开始拖，主进程就把猫移回窗口正中（平移清零）。抓取点要按猫算，不按窗口算，
      // 否则贴边时猫会突然跳开鼠标（比如在屏幕右下角时往左上跳）。
      const shift = catShift.current;
      grab.current = {
        offsetX: e.clientX - shift.x,
        offsetY: e.clientY - shift.y,
        startX: e.screenX,
        startY: e.screenY,
        moved: false,
      };
      setDragging(true);
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    },
    [handleMouseMove, handleMouseUp],
  );

  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    window.petAPI?.contextMenu();
  }, []);

  // ---- 这一刻处在什么情境 ------------------------------------------------------
  // 「预览动作」菜单里的情境按同样的规则显示，相当于假装正处在这个情境里。
  const pa = transient ? null : previewSlot;
  const eatNow = pa ? null : eating;
  const isSatisfied = pa ? pa === 'eatdone' : !!satisfied;
  const dragged = pa ? pa === 'drag' : motion?.mode === 'drag';
  const phase = pa ? (PHASE_SLOTS.includes(pa) ? pa : '') : (motion?.phase ?? '');
  const walking = pa ? pa === 'walk' || pa === 'run' || pa === 'climb' : !!motion?.walking;
  const running = pa ? pa === 'run' : !!motion?.running;
  const climbing = pa ? pa === 'climb' : rot !== 0;
  const watching = pa ? pa === 'teasewatch' : teasing;
  // 逗猫时的玩法（追 / 准备扑 / 坐着拨弄），由主进程按距离和玩具动没动决定
  const teaseAct = pa
    ? pa === 'teasecrouch'
      ? 'crouch'
      : pa === 'teasepaw'
        ? 'paw'
        : ''
    : teasing
      ? (motion?.tease ?? '')
      : '';
  const roaming = motion?.mode === 'surface' || motion?.mode === 'jump';
  // 自由活动时停着不动（鼠标在旁边、刚落地…）也算坐着，不要回到「闲置」的睡觉图
  const fidget = pa
    ? REST_SLOTS.includes(pa)
      ? pa
      : ''
    : motion?.fidget ||
      (roaming && !walking && !phase && !activity.focus && !activity.onBreak ? 'sit' : '');

  // 一个情境里有多个动作可选时随机挑一个，但同一个情境里要一直播同一个（每帧都会重新渲染），
  // 所以随机数只在情境变化时重新掷一次。
  const situation = [
    info.id,
    transient ? transient.kind + ':' + transient.action : '',
    activity.focus,
    activity.paused,
    activity.onBreak,
    eatNow ? eatNow.food.id : '',
    isSatisfied,
    dragged,
    phase,
    walking,
    running,
    climbing,
    watching,
    teaseAct,
    fidget,
  ].join('|');
  const [roll, setRoll] = useState(() => ({ key: '', seed: Math.random() }));
  if (roll.key !== situation) setRoll({ key: situation, seed: Math.random() });
  const rand = () => roll.seed;
  const slot = (id: string) => resolveSlot(fig, id, REGISTRY, rand);
  const direct = (id: string) => pickAction(fig, fig.slots[id] ?? [], rand);

  const ambient = ambientAction(
    fig,
    { focus: activity.focus, paused: activity.paused, onBreak: activity.onBreak, now },
    rand,
  );
  let actionId = transient?.action ?? ambient;
  // 逗猫时站着不动就蹦蹦跳跳地盯着玩具
  if (!transient && teasing && !motion?.walking && hasActionFile(fig, 'play')) actionId = 'play';
  let motionName: string = actionMotion(fig, actionId);
  let showFood: FigureFood | null = null;
  let showPaw = false;
  if (!transient) {
    // 情境映射了动作就直接播放它；多段动作（起跳 → 空中 → 落地）是主进程按阶段（motion.phase）
    // 依次切换，所以 GIF 会自然连播。没有映射的情境按 figure-slots.json 的 fallback 往下找，
    // 都没有就用当前动作 + CSS 动效（摇摆 / 跑 / 跳 / 咀嚼 …）凑出来。
    // 情境自带的 CSS 动效（逗猫的扭屁股 / 拨弄，被拎起来时晃荡），优先于动作自己的动效
    let cssMotion = '';
    // 醒着的情境没有动作时：先用 sit / fidget / teasewatch，再不行用「调皮」（睁着眼），
    // 别用闲置——内置猫和大多数角色的闲置都是睡觉。
    const awake = () => awakeFallback(fig, REGISTRY, rand);
    const ambientSleeps = !activity.focus;
    let found: string | null = null;
    let usedAwakeFallback = false;
    if (eatNow) {
      found = eatNow.action;
      if (!found) {
        found = awake();
        usedAwakeFallback = true;
        showFood = eatNow.food;
      }
    } else if (isSatisfied) {
      found = satisfied?.action ?? slot('eatdone');
      if (!found) {
        found = awake();
        usedAwakeFallback = true;
      }
    } else if (dragged) {
      // 被拎起来：没有专门的动作就用醒着的动作（坐着 / 调皮），别用睡觉的闲置图；
      // 动作本身不带动效时整个身子跟着鼠标晃荡
      found = slot('drag');
      if (!found) {
        found = awake();
        usedAwakeFallback = true;
      }
      if (!found || actionMotion(fig, found) === 'none' || usedAwakeFallback) cssMotion = 'dangle';
    }
    else if (phase) found = slot(phase);
    else if (walking) {
      found = (climbing ? direct('climb') : null) ?? slot(running ? 'run' : 'walk');
    } else if (teaseAct === 'crouch') {
      found = direct('teasecrouch');
      if (!found) {
        found = slot('teasecrouch');
        cssMotion = 'wiggle';
      }
    } else if (teaseAct === 'paw') {
      found = direct('teasepaw');
      if (!found) {
        found = slot('teasepaw');
        cssMotion = 'paw';
        showPaw = true;
      }
    } else if (watching) found = slot('teasewatch');
    else if (fidget === 'sleep') found = slot('sleep');
    else if (fidget) {
      found = slot(fidget) ?? awake();
      usedAwakeFallback = !found;
    }

    if (found) {
      actionId = found;
      motionName = cssMotion || (usedAwakeFallback && eatNow ? 'munch' : actionMotion(fig, found));
    } else {
      if (usedAwakeFallback && ambientSleeps && hasActionFile(fig, 'play')) {
        actionId = 'play';
        motionName = actionMotion(fig, actionId);
      }
      if (cssMotion) {
        motionName = cssMotion;
      } else if (eatNow) {
        showFood = eatNow.food;
        motionName = 'munch';
      } else if (phase === 'jumpair' || phase === 'pounceair') {
        motionName = phase === 'pounceair' ? 'hop' : 'leap';
      } else if (walking) {
        motionName = running ? 'run' : 'waddle';
      } else if (usedAwakeFallback) {
        motionName = 'breathe';
      }
    }
  }

  // 素材按朝向命名：需要的朝向没有文件就用另一侧镜像。预览时统一朝左。
  const faceRight = transient?.kind === 'preview' || pa ? false : !!motion?.flip;
  const source = actionSource(info, actionId, faceRight);
  const size = Math.round(actionSize(fig, actionId) * scale);

  // 引擎需要知道猫现在多大，才能把脚底贴在边缘上
  useEffect(() => {
    window.petAPI?.setCatSize(size);
  }, [size]);

  const upright = rot === 0;
  // 专注时的任务标题在单独的固定小窗里（electron/focus-pill.cjs），不跟着小猫走
  const focusing = activity.focus && !transient;
  const isCelebrating = transient?.kind === 'celebrate';
  const inventoryText = food ? '  ' + food.foods.map((f) => `${f.emoji}${f.units + f.servings}`).join(' ') : '';
  const bubbleText = toast
    ? toast
    : isCelebrating
      ? '完成啦! 🎉'
      : transient
        ? `${fig.texts.noun}玩得正开心 🐾`
        : teasing
          ? '来玩呀~ 🦋'
          : activity.onBreak
            ? '休息一下 ☕'
            : '点我打开 ✨' + inventoryText;
  const showBubble =
    !!toast || (((hovered && !dragging) || isCelebrating) && !focusing && upright);

  return (
    <div className="pet-stage">
      <div
        className={`pet pet--m-${motionName} ${dragging ? 'pet--dragging' : ''}`}
        style={{
          width: maxSize + 20,
          height: maxSize + 20,
          // 窗口被限制在一块显示器里时，把猫反向挪回贴边的位置（见 pet-roam.cjs place()）
          transform:
            motion?.ox || motion?.oy
              ? `translate(${motion.ox ?? 0}px, ${motion.oy ?? 0}px)`
              : undefined,
        }}
        onMouseDown={handleMouseDown}
        onContextMenu={handleContextMenu}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        title="点我打开/收起主界面 · 拖我移动 · 右键预览动作/退出"
      >
        {showBubble && <div className="pet-bubble">{bubbleText}</div>}
        {/* 身体整体旋转（贴墙 / 倒挂），翻转决定朝向；气泡和标题始终保持正立 */}
        <div className="pet-body" style={{ transform: 'rotate(' + angle.current + 'deg)' }}>
          <div className={'pet-flip' + (source?.mirrored ? ' pet-flip--right' : '')}>
            <div className="pet-cat-wrap">
              <PetView
                url={source?.url ?? null}
                pixelated={fig.pixelated}
                size={size}
                alt={`${fig.name} - ${actionId}`}
                brokenUrls={brokenUrls}
                onImageError={(url) => {
                  // 某个文件坏了：这个动作改用内置小猫的闲置 GIF。
                  setBrokenUrls((prev) => new Set(prev).add(url));
                }}
              />
            </div>
            {showPaw && (
              <div
                className="pet-paw"
                style={{
                  width: Math.round(size * 0.2),
                  height: Math.round(size * 0.2),
                  left: 'calc(50% - ' + Math.round(size * 0.52) + 'px)',
                  top: 'calc(50% + ' + Math.round(size * 0.12) + 'px)',
                }}
              >
                <PawArt />
              </div>
            )}
            {showFood && (
              <div
                key={showFood.id}
                className={'pet-food pet-food--' + (showFood.builtinArt ?? 'custom')}
                style={{
                  width: Math.round(size * 0.46),
                  height: Math.round(size * 0.29),
                  left: 'calc(50% - ' + Math.round(size * 0.62) + 'px)',
                  top: 'calc(50% + ' + Math.round(size * 0.14) + 'px)',
                }}
              >
                <FoodArt food={showFood} baseUrl={info.baseUrl} size={size} />
              </div>
            )}
            <div
              className="pet-shadow"
              style={{
                width: Math.round(size * 0.63),
                top: 'calc(50% + ' + Math.round(size * 0.4) + 'px)',
              }}
            />
          </div>
        </div>
        {heartsKey > 0 && (
          <div key={heartsKey} className="pet-hearts">
            <span>❤</span>
            <span>💕</span>
            <span>❤</span>
          </div>
        )}
      </div>
    </div>
  );
};

export default DesktopPet;
