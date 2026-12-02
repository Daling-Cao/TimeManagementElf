// 角色解析的纯函数（src/pet/figure.ts）。用 Node 24 自带的 TS 类型擦除运行：
//   node --test "tests/*.test.ts"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import registryData from '../electron/figure-slots.json' with { type: 'json' };
import {
  actionMotion,
  actionRefs,
  actionSize,
  actionSource,
  ambientAction,
  awakeFallback,
  maxFigureSize,
  newItemId,
  pickAction,
  resolveSlot,
} from '../src/pet/figure.ts';
import type { Figure, FigureAction, FigureInfo, SlotRegistry } from '../src/pet/figure.ts';

const registry = registryData as SlotRegistry;

const act = (files: FigureAction['files'], extra: Partial<FigureAction> = {}): FigureAction => ({
  name: 'a',
  files,
  motion: 'none',
  ...extra,
});

function makeFigure(over: Partial<Figure> = {}): Figure {
  return {
    schemaVersion: 1,
    id: 'test-fig',
    name: '测试',
    version: '1.0.0',
    author: '',
    description: '',
    pixelated: false,
    size: 190,
    texts: { noun: '测试', feedMenu: '', teaseMenu: '' },
    actions: {
      idle: act({ l: 'idle.gif' }, { motion: 'breathe' }),
      sleep: act({ l: 'sleep.gif' }),
      walk: act({ l: 'walk-l.gif', r: 'walk-r.gif' }),
      jumpL: act({ l: 'jump-l.gif' }),
      jumpR: act({ r: 'jump-r.gif' }),
      empty: act({}),
    },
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
    ...over,
  };
}

const info = (figure: Figure): FigureInfo => ({
  id: figure.id,
  name: figure.name,
  version: figure.version,
  builtin: false,
  figure,
  baseUrl: 'elf-figure://figures/test-fig/',
});

test('resolveSlot uses fallback run→walk', () => {
  const fig = makeFigure({ slots: { walk: ['walk'] } });
  assert.equal(resolveSlot(fig, 'run', registry), 'walk');
  assert.equal(resolveSlot(fig, 'climb', registry), 'walk');
  assert.equal(resolveSlot(fig, 'walk', registry), 'walk');
});

test('resolveSlot follows the chain (teasepaw → teasewatch → sit)', () => {
  const fig = makeFigure({ slots: { sit: ['idle'] } });
  assert.equal(resolveSlot(fig, 'teasepaw', registry), 'idle');
  // teasewatch 没有回退：没填就由调用方用「调皮」，和以前一样
  assert.equal(resolveSlot(fig, 'teasewatch', registry), null);
  assert.equal(resolveSlot(fig, 'teasecrouch', registry), null);
  // teasecrouch → pouncestart → teasewatch
  const fig2 = makeFigure({ slots: { sit: ['idle'], teasewatch: ['jumpL'] } });
  assert.equal(resolveSlot(fig2, 'teasecrouch', registry), 'jumpL');
  assert.equal(resolveSlot(fig2, 'teasepaw', registry), 'jumpL');
});

test('resolveSlot returns null when chain empty', () => {
  const fig = makeFigure({ slots: { sleep: ['sleep'] } });
  assert.equal(resolveSlot(fig, 'run', registry), null);
  assert.equal(resolveSlot(fig, 'drag', registry), null);
  assert.equal(resolveSlot(fig, 'no-such-slot', registry), null);
});

test('pickAction skips actions without files', () => {
  const fig = makeFigure();
  assert.equal(pickAction(fig, ['empty', 'missing', 'walk'], () => 0), 'walk');
  assert.equal(pickAction(fig, ['empty', 'missing'], () => 0.5), null);
  assert.equal(pickAction(fig, [], () => 0.5), null);
  // 随机挑：rand 决定下标
  assert.equal(pickAction(fig, ['idle', 'sleep'], () => 0), 'idle');
  assert.equal(pickAction(fig, ['idle', 'sleep'], () => 0.99), 'sleep');
});

test('actionSource mirrors single side', () => {
  const i = info(makeFigure());
  assert.deepEqual(actionSource(i, 'jumpL', false), { url: 'elf-figure://figures/test-fig/jump-l.gif', mirrored: false });
  assert.deepEqual(actionSource(i, 'jumpL', true), { url: 'elf-figure://figures/test-fig/jump-l.gif', mirrored: true });
  assert.deepEqual(actionSource(i, 'jumpR', true), { url: 'elf-figure://figures/test-fig/jump-r.gif', mirrored: false });
  assert.deepEqual(actionSource(i, 'jumpR', false), { url: 'elf-figure://figures/test-fig/jump-r.gif', mirrored: true });
  assert.deepEqual(actionSource(i, 'walk', true), { url: 'elf-figure://figures/test-fig/walk-r.gif', mirrored: false });
  assert.equal(actionSource(i, 'empty', false), null);
  assert.equal(actionSource(i, 'missing', false), null);
});

test('actionSource encodes file names', () => {
  const fig = makeFigure({ actions: { a: act({ l: 'my cat.gif' }) } });
  assert.equal(actionSource(info(fig), 'a', false)?.url, 'elf-figure://figures/test-fig/my%20cat.gif');
});

const sleepAtNight = () =>
  makeFigure({
    behavior: {
      ...makeFigure().behavior,
      schedule: [{ from: '22:00', to: '07:00', actions: ['sleep'] }],
    },
  });
const idleCtx = (h: number, m: number) => ({
  focus: false,
  paused: false,
  onBreak: false,
  now: new Date(2026, 11, 2, h, m),
});

test('ambientAction uses schedule 22:00–07:00 at 23:30', () => {
  const fig = sleepAtNight();
  assert.equal(ambientAction(fig, idleCtx(23, 30)), 'sleep');
  assert.equal(ambientAction(fig, idleCtx(12, 0)), 'idle');
});

test('ambientAction wraps midnight at 06:59', () => {
  const fig = sleepAtNight();
  assert.equal(ambientAction(fig, idleCtx(6, 59)), 'sleep');
  assert.equal(ambientAction(fig, idleCtx(7, 0)), 'idle');
});

test('ambientAction: focus / paused / break lists and defaults', () => {
  const base = makeFigure();
  const fig = makeFigure({ behavior: { ...base.behavior, focus: ['walk'], break: ['jumpL'] } });
  assert.equal(ambientAction(fig, { ...idleCtx(12, 0), focus: true }), 'walk');
  // paused 为空 = 和专注一样
  assert.equal(ambientAction(fig, { ...idleCtx(12, 0), focus: true, paused: true }), 'walk');
  assert.equal(ambientAction(fig, { ...idleCtx(12, 0), onBreak: true }), 'jumpL');
  // 专注列表为空：回到闲置
  assert.equal(ambientAction(base, { ...idleCtx(12, 0), focus: true }), 'idle');
  // 连闲置都没有：第一个动作
  const bare = makeFigure({ behavior: { ...base.behavior, idle: [] } });
  assert.equal(ambientAction(bare, idleCtx(12, 0)), 'idle');
});

test('awakeFallback never returns sleep', () => {
  // 只映射了睡觉：没有醒着的动作可用
  const fig = makeFigure({ slots: { sleep: ['sleep'] } });
  assert.equal(awakeFallback(fig, registry), null);
  // 坐下也映射成了睡觉动作：仍然不用它
  const fig2 = makeFigure({ slots: { sleep: ['sleep'], sit: ['sleep'] } });
  assert.equal(awakeFallback(fig2, registry), null);
  // sit → fidget → teasewatch 依次找
  const fig3 = makeFigure({ slots: { sleep: ['sleep'], teasewatch: ['jumpL'] } });
  assert.equal(awakeFallback(fig3, registry), 'jumpL');
  const fig4 = makeFigure({ slots: { sit: ['idle'], teasewatch: ['jumpL'] } });
  assert.equal(awakeFallback(fig4, registry), 'idle');
});

test('actionSize / maxFigureSize / actionMotion', () => {
  const fig = makeFigure({
    size: 150,
    actions: { a: act({ l: 'a.gif' }, { size: 220, motion: 'hop' }), b: act({ l: 'b.gif' }) },
  });
  assert.equal(actionSize(fig, 'a'), 220);
  assert.equal(actionSize(fig, 'b'), 150);
  assert.equal(actionSize(fig, 'missing'), 150);
  assert.equal(maxFigureSize(fig), 220);
  assert.equal(maxFigureSize(makeFigure({ size: 150, actions: {} })), 150);
  assert.equal(actionMotion(fig, 'a'), 'hop');
  assert.equal(actionMotion(fig, 'b'), 'none');
  assert.equal(actionMotion(fig, 'missing'), 'none');
});

test('actionRefs lists slot/behavior/food uses', () => {
  const base = makeFigure();
  const fig = makeFigure({
    slots: { walk: ['walk'], run: ['idle'] },
    behavior: { ...base.behavior, idle: ['walk', 'idle'] },
    foods: [
      {
        id: 'pizza',
        name: '披萨',
        unit: '块',
        emoji: '🍕',
        servingsPerUnit: 1,
        earnedBy: [{ trigger: 'pomodoro', amount: 1 }],
        eat: ['walk'],
        eatSeconds: 5,
        done: ['idle'],
        toastEat: '',
        toastEmpty: '',
      },
    ],
  });
  assert.deepEqual(actionRefs(fig, 'walk', registry), ['情境：走路', '行为：闲置', '食物：披萨 · 吃']);
  assert.deepEqual(actionRefs(fig, 'idle', registry), ['情境：奔跑', '行为：闲置', '食物：披萨 · 吃完']);
  assert.deepEqual(actionRefs(fig, 'sleep', registry), []);
});

test('actionRefs covers every behavior list', () => {
  const fig = makeFigure({
    behavior: {
      idle: ['x'],
      focus: ['x'],
      paused: ['x'],
      break: ['x'],
      celebrate: { actions: ['x'], seconds: 6 },
      random: [{ actions: ['y'], minMinutes: 1, maxMinutes: 2, seconds: 3 }, { actions: ['x'], minMinutes: 1, maxMinutes: 2, seconds: 3 }],
      schedule: [{ from: '22:00', to: '07:00', actions: ['x'] }],
    },
  });
  assert.deepEqual(actionRefs(fig, 'x', registry), [
    '行为：闲置',
    '行为：专注',
    '行为：暂停',
    '行为：休息',
    '行为：庆祝',
    '行为：随机',
    '行为：时间段',
  ]);
});

test('newItemId uses a valid name, else prefix + number, never a taken id', () => {
  assert.equal(newItemId('eatPizza', 'action', []), 'eatPizza');
  assert.equal(newItemId('eat pizza', 'action', []), 'eat-pizza');
  assert.equal(newItemId('吃披萨', 'action', ['action1']), 'action2');
  assert.equal(newItemId('idle', 'action', ['idle']), 'action1');
  assert.equal(newItemId('__proto__', 'food', []), 'food1');
  assert.equal(newItemId('x'.repeat(40), 'food', []), 'food1');
});
