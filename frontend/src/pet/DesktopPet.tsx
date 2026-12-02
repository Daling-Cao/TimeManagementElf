import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PetView from './PetView';
import {
  DEFAULT_THEME_ID,
  allThemes,
  behaviorOf,
  getTheme,
  hasState,
  idleStateAt,
  actionSource,
  loadPetScale,
  loadThemeId,
  savePetScale,
  maxThemeSize,
  saveThemeId,
  stateMotion,
  stateSize,
} from './theme';
import type { PetTheme } from './theme';
import type { Inventory } from './figure';
import type {
  CustomPetTheme,
  FoodKind,
  PetBehavior,
  PetMotionMessage,
  PetStateId,
} from './petAPI';

// 旧的主题选择，在任何 effect 写 localStorage 之前（模块加载时）读一次，原样上报给主进程
// 用来迁移旧库存 / 选中角色。
const LEGACY_THEME_AT_LOAD: string = (() => {
  try {
    return localStorage.getItem('pet-theme') ?? '';
  } catch {
    return '';
  }
})();

const DRAG_THRESHOLD = 4; // px of movement before it counts as a drag

// "fast" mode (add ?fast to the pet URL) shortens the random cooldowns so the
// behaviour can be demoed without waiting half an hour.
const FAST = new URLSearchParams(window.location.search).has('fast');
const PREVIEW_SECONDS = 6;
// 动作库里属于多段动作某一段的动作（预览时直接当作那一段）
const PHASE_ACTIONS = ['jumpstart', 'jumpair', 'jumpland', 'pouncestart', 'pounceair', 'pounceland'];
const REST_ACTIONS = ['sit', 'lick', 'stretch', 'sleep'];

type TransientKind = 'celebrate' | 'random' | 'preview';
interface Transient {
  kind: TransientKind;
  state: PetStateId;
  /** index into behavior.random (for kind 'random') */
  rule?: number;
}

interface Activity {
  focus: boolean;
  title: string;
  paused: boolean;
  onBreak: boolean;
}

const EATING_SECONDS = 5;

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

/** The state to show when nothing transient is playing. */
function ambientState(theme: PetTheme, activity: Activity, now: Date): PetStateId {
  const b = behaviorOf(theme);
  let state: PetStateId;
  if (activity.focus) state = activity.paused ? b.paused || b.focus : b.focus;
  else if (activity.onBreak) state = b.break || idleStateAt(theme, now);
  else state = idleStateAt(theme, now);
  return hasState(theme, state) ? state : 'idle';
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
  // 「预览动作」菜单里选的动作库动作（走路 / 跳跃 / 舔毛 / 吃猫条 …）
  const [previewAction, setPreviewAction] = useState<string | null>(null);
  const previewTimer = useRef<number | undefined>(undefined);
  const [now, setNow] = useState(() => new Date());
  // 自由活动引擎（主进程）发来的动作
  const [motion, setMotion] = useState<PetMotionMessage | null>(null);
  const angle = useRef(0);
  const [toast, setToast] = useState('');
  const toastTimer = useRef<number | undefined>(undefined);
  const [eating, setEating] = useState<FoodKind | null>(null);
  const eatingTimer = useRef<number | undefined>(undefined);
  const [heartsKey, setHeartsKey] = useState(0);
  // 吃完后的满足动作（舔嘴、冒爱心）持续一小会儿
  const [satisfied, setSatisfied] = useState(false);
  const [food, setFood] = useState<Inventory | null>(null);
  const [themeId, setThemeId] = useState<string>(() => loadThemeId());
  // 用户上传的主题由主进程保存；null = 还没读到（先别把保存的选择当成无效）。
  const [customThemes, setCustomThemes] = useState<CustomPetTheme[] | null>(
    window.petThemesAPI ? null : [],
  );
  const [brokenUrls, setBrokenUrls] = useState<ReadonlySet<string>>(() => new Set());
  const themes = useMemo(() => allThemes(customThemes ?? []), [customThemes]);
  const theme = getTheme(themeId, themes);
  const behavior = behaviorOf(theme);
  const [scale, setScale] = useState<number>(() => loadPetScale());

  const teasing = motion?.mode === 'tease';
  const rot = motion?.rot ?? 0;
  let petState = transient?.state ?? ambientState(theme, activity, now);
  // 逗猫时站着不动就蹦蹦跳跳地盯着玩具
  if (!transient && teasing && !motion?.walking && hasState(theme, 'play')) petState = 'play';

  // ---- custom theme list ---------------------------------------------------
  const reloadCustomThemes = useCallback(() => {
    window.petThemesAPI
      ?.list()
      .then((list) => {
        setCustomThemes(list);
        setBrokenUrls(new Set());
      })
      .catch(() => setCustomThemes([]));
  }, []);

  useEffect(() => {
    reloadCustomThemes();
  }, [reloadCustomThemes]);

  // 猫条 / 猫粮库存（悬停气泡里显示）
  useEffect(() => {
    window.petAPI
      ?.getFood()
      .then(setFood)
      .catch(() => undefined);
  }, []);

  const showToast = useCallback((text: string, seconds = 3.6) => {
    window.clearTimeout(toastTimer.current);
    setToast(text);
    toastTimer.current = window.setTimeout(() => setToast(''), seconds * 1000);
  }, []);

  // 保存的主题被删掉了（或不存在）：回到默认主题。
  useEffect(() => {
    if (customThemes === null) return;
    if (!themes.some((t) => t.id === themeId)) {
      setThemeId(DEFAULT_THEME_ID);
      // 没有旧的主题接口时不改写保存的选择：它是迁移用的旧值（见 LEGACY_THEME_AT_LOAD）。
      if (window.petThemesAPI) saveThemeId(DEFAULT_THEME_ID);
    }
  }, [customThemes, themes, themeId]);

  // 主进程迁移旧库存 / 选中角色要用到旧的主题选择：启动时上报一次（Task 8 起由新的宠物页负责）。
  useEffect(() => {
    window.petAPI?.reportLegacyTheme(LEGACY_THEME_AT_LOAD);
  }, []);

  // 右键菜单「大小」的勾选
  useEffect(() => {
    window.petAPI?.reportScale(scale);
  }, [scale]);

  // ---- window size follows the theme's largest animation ------------------
  const maxSize = Math.round(maxThemeSize(theme) * scale);
  useEffect(() => {
    window.petAPI?.resize(Math.max(160, maxSize + 50), maxSize + 50);
  }, [maxSize]);

  // ---- clock for time-of-day rules ----------------------------------------
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), FAST ? 5_000 : 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // ---- transient states (celebrate / random / preview) ---------------------
  const transientTimer = useRef<number | undefined>(undefined);
  const nextRandomAt = useRef<number[]>([]);

  const scheduleRandom = useCallback((rules: PetBehavior['random'], only?: number) => {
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
      setPreviewAction(null);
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

  // Re-plan random appearances whenever the theme's random rules change.
  const randomKey = JSON.stringify(behavior.random);
  useEffect(() => {
    scheduleRandom(behavior.random);
    // randomKey 代表 behavior.random 的内容
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [randomKey, scheduleRandom]);

  // Latest values for the interval / IPC callbacks below.
  const live = useRef({ theme, behavior, activity, transient });
  live.current = { theme, behavior, activity, transient };

  // Randomly do something while idle (never more often than each rule's gap).
  useEffect(() => {
    const tick = window.setInterval(
      () => {
        const { theme: t, behavior: b, activity: a, transient: tr } = live.current;
        if (a.focus || a.onBreak || tr) return;
        const due = b.random.findIndex(
          (rule, i) => hasState(t, rule.state) && Date.now() >= (nextRandomAt.current[i] ?? Infinity),
        );
        if (due < 0) return;
        const rule = b.random[due];
        playTransient({ kind: 'random', state: rule.state, rule: due }, rule.seconds, () =>
          scheduleRandom(live.current.behavior.random, due),
        );
      },
      FAST ? 1_000 : 20_000,
    );
    return () => window.clearInterval(tick);
  }, [playTransient, scheduleRandom]);

  // ---- messages from the main process --------------------------------------
  useEffect(() => {
    const off = window.petAPI?.onState((data) => {
      const { theme: t, behavior: b } = live.current;
      if (data.type === 'motion') {
        angle.current = shortestAngle(angle.current, data.rot);
        setMotion(data);
      } else if (data.type === 'toast') {
        showToast(data.text);
      } else if (data.type === 'reward') {
        setFood(data.inventory);
        showToast(
          data.granted.some((g) => g.foodId === 'treat') ? '获得 1 根猫条 🐟 记录写完啦' : '获得 1 小包猫粮 🥣 够吃 2 次',
          5,
        );
        const state = hasState(t, b.celebrate.state) ? b.celebrate.state : 'celebrate';
        playTransient({ kind: 'celebrate', state }, 4);
      } else if (data.type === 'feed') {
        setFood(data.inventory);
        window.clearTimeout(eatingTimer.current);
        const kind: FoodKind = data.foodId === 'treat' ? 'treat' : 'kibble';
        setEating(kind);
        showToast(kind === 'treat' ? '吧唧吧唧~ 好吃! 🐟' : '嘎吱嘎吱~ 🥣', EATING_SECONDS);
        eatingTimer.current = window.setTimeout(() => {
          setEating(null);
          setHeartsKey((k) => k + 1);
          setSatisfied(true);
          window.setTimeout(() => setSatisfied(false), 2500);
          showToast('喵~ 好满足 ❤', 2.4);
        }, EATING_SECONDS * 1000);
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
      } else if (data.type === 'theme') {
        setThemeId(data.id);
        saveThemeId(data.id);
        stopTransient();
      } else if (data.type === 'scale') {
        setScale(data.scale);
        savePetScale(data.scale);
      } else if (data.type === 'themes-changed') {
        reloadCustomThemes();
      } else if (data.type === 'celebrate') {
        const state = hasState(t, b.celebrate.state) ? b.celebrate.state : 'celebrate';
        playTransient({ kind: 'celebrate', state }, b.celebrate.seconds);
      } else if (data.type === 'preview') {
        playTransient({ kind: 'preview', state: data.id }, PREVIEW_SECONDS);
      } else if (data.type === 'preview-action') {
        stopTransient();
        window.clearTimeout(previewTimer.current);
        setPreviewAction(data.action);
        if (data.action === 'eatdone') setHeartsKey((k) => k + 1);
        previewTimer.current = window.setTimeout(
          () => setPreviewAction(null),
          PREVIEW_SECONDS * 1000,
        );
      }
    });
    return () => {
      window.clearTimeout(transientTimer.current);
      window.clearTimeout(toastTimer.current);
      window.clearTimeout(eatingTimer.current);
      window.clearTimeout(previewTimer.current);
      off?.();
    };
  }, [playTransient, stopTransient, reloadCustomThemes, showToast]);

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
      grab.current = {
        offsetX: e.clientX,
        offsetY: e.clientY,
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

  // 动作：主题里为这个动作上传了 GIF（朝左 / 朝右）就直接播放它；多段动作（起跳 → 空中 → 落地）
  // 是主进程按阶段（motion.phase）依次切换，所以 GIF 会自然连播。没上传的动作回退到默认的摇摆效果。
  let motionName: string = stateMotion(theme, petState);
  let customAction = false;
  let mirrorAction = false;
  let showFood: FoodKind | null = null;
  let showPaw = false;
  if (!transient) {
    // 「预览动作」菜单里的动作库动作按同样的规则显示，相当于假装正在做这个动作。
    const pa = previewAction;
    const faceRight = pa ? false : !!motion?.flip;
    const eatKind: FoodKind | null = pa
      ? pa === 'eattreat'
        ? 'treat'
        : pa === 'eatkibble'
          ? 'kibble'
          : null
      : eating;
    const isSatisfied = pa ? pa === 'eatdone' : satisfied;
    const dragged = pa ? pa === 'drag' : motion?.mode === 'drag';
    const phase = pa ? (PHASE_ACTIONS.includes(pa) ? pa : '') : (motion?.phase ?? '');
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
    // 没上传专门的素材时，用别的动作 + CSS 动效凑出来（扭屁股 / 小爪子拨）
    let teaseMotion = '';
    const roaming = motion?.mode === 'surface' || motion?.mode === 'jump';
    // 自由活动时停着不动（鼠标在旁边、刚落地…）也算坐着，不要回到「闲置」的睡觉图
    const fidget = pa
      ? REST_ACTIONS.includes(pa)
        ? pa
        : ''
      : motion?.fidget ||
        (roaming && !walking && !phase && !activity.focus && !activity.onBreak ? 'sit' : '');
    const pick = (...ids: string[]) => {
      for (const id of ids) {
        const found = actionSource(theme, id, faceRight);
        if (found) return found;
      }
      return null;
    };
    // 醒着的动作没有素材时：先用其他「醒着」的休息动作，再不行用「调皮」状态（睁着眼），
    // 别用「闲置」——内置主题和大多数主题的闲置都是睡觉。
    const awake = () => pick('sit', 'lick', 'stretch', 'teasewatch');
    const ambientSleeps = petState === 'idle';
    let found: { state: string; mirrored: boolean } | null = null;
    let awakeFallback = false;
    if (eatKind) {
      found = pick(eatKind === 'treat' ? 'eattreat' : 'eatkibble');
      if (!found) {
        found = awake();
        awakeFallback = true;
        showFood = eatKind;
      }
    } else if (isSatisfied) {
      found = pick('eatdone');
      if (!found) {
        found = awake();
        awakeFallback = true;
      }
    } else if (dragged) found = pick('drag');
    else if (phase) found = pick(phase);
    else if (walking) {
      found = pick(...(climbing ? ['climb'] : []), ...(running ? ['run'] : []), 'walk');
    } else if (teaseAct === 'crouch') {
      found = pick('teasecrouch');
      if (!found) {
        found = pick('pouncestart', 'teasewatch');
        teaseMotion = 'wiggle';
      }
    } else if (teaseAct === 'paw') {
      found = pick('teasepaw');
      if (!found) {
        found = pick('teasewatch', 'sit');
        teaseMotion = 'paw';
        showPaw = true;
      }
    } else if (watching) found = pick('teasewatch');
    else if (fidget === 'sleep') found = pick('sleep');
    else if (fidget) {
      found = pick(fidget, 'sit', 'lick', 'stretch');
      awakeFallback = !found;
    }

    if (found) {
      petState = found.state;
      motionName = teaseMotion || (awakeFallback && eatKind ? 'munch' : 'none');
      customAction = true;
      mirrorAction = found.mirrored;
    } else {
      if (awakeFallback && ambientSleeps) petState = 'play';
      if (teaseMotion) {
        motionName = teaseMotion;
      } else if (eatKind) {
        showFood = eatKind;
        motionName = 'munch';
      } else if (phase === 'jumpair' || phase === 'pounceair') {
        motionName = phase === 'pounceair' ? 'hop' : 'leap';
      } else if (walking) {
        motionName = running ? 'run' : 'waddle';
      } else if (awakeFallback) {
        motionName = 'breathe';
      }
    }
  }

  const size = Math.round(stateSize(theme, petState) * scale);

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
        ? '喵~ 🐾'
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
          <div className={'pet-flip' + ((customAction ? mirrorAction : transient?.state.startsWith('act-') ? false : motion?.flip) ? ' pet-flip--right' : '')}>
            <div className="pet-cat-wrap">
              <PetView
                theme={theme}
                state={petState}
                size={size}
                brokenUrls={brokenUrls}
                onImageError={(url) => {
                  if (theme.kind === 'custom') {
                    // 上传的某个文件坏了：只有这个状态改用内置小猫。
                    setBrokenUrls((prev) => new Set(prev).add(url));
                    return;
                  }
                  // A broken/missing theme asset falls back to the built-in cat.
                  setThemeId(DEFAULT_THEME_ID);
                  if (window.petThemesAPI) saveThemeId(DEFAULT_THEME_ID);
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
                key={showFood}
                className={'pet-food pet-food--' + showFood}
                style={{
                  width: Math.round(size * 0.46),
                  height: Math.round(size * 0.29),
                  left: 'calc(50% - ' + Math.round(size * 0.62) + 'px)',
                  top: 'calc(50% + ' + Math.round(size * 0.14) + 'px)',
                }}
              >
                {showFood === 'treat' ? <TreatArt /> : <KibbleArt />}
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
