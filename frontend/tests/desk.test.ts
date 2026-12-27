import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { itemsAhead, itemsOn, type AgendaInput } from '../src/desk/agenda.ts';
import { paintingFor, poemFor } from '../src/desk/daily.ts';
import { festivals, lunarDate, solarTerm } from '../src/desk/lunar.ts';
import { PAINTINGS } from '../src/desk/paintings.ts';
import { POEMS } from '../src/desk/poems.ts';

const local = (day: string, time: string) => new Date(`${day}T${time}:00`).toISOString();

const input: AgendaInput = {
  today: '2026-12-27',
  planIds: ['b', 'a'],
  tasks: [
    { id: 'a', title: '规划里第二', status: 'pending' },
    { id: 'b', title: '规划里第一', status: 'in_progress' },
    { id: 'old', title: '过期', status: 'pending', dueDate: '2026-12-20' },
    { id: 'done', title: '今天做完', status: 'completed', completedAt: local('2026-12-27', '10:00') },
    { id: 'old-done', title: '以前做完', status: 'completed', completedAt: local('2026-12-01', '10:00') },
    { id: 'next', title: '明天', status: 'pending', dueDate: '2026-12-28' },
    { id: 'conv', title: '由日程转来', status: 'pending', dueDate: '2026-12-29', sourceEventId: 'e-conv' },
    { id: 'idle', title: '没排期', status: 'pending' },
  ],
  events: [
    { id: 'trip', calendarId: 'c', title: '出差', start: '2026-12-28', end: '2026-12-31', allDay: true },
    { id: 'm', calendarId: 'c', title: '例会', start: local('2026-12-27', '14:30'), end: local('2026-12-27', '15:00'), allDay: false },
    { id: 'late', calendarId: 'c', title: '到零点', start: local('2026-12-27', '23:00'), end: local('2026-12-28', '00:00'), allDay: false },
    { id: 'e-conv', calendarId: 'c', title: '已转任务', start: '2026-12-29', end: '2026-12-30', allDay: true },
  ],
};

test('today: events by time, then plan order, overdue, done last', () => {
  const items = itemsOn('2026-12-27', input);
  assert.deepEqual(items.map((i) => i.id), ['m', 'late', 'b', 'a', 'old', 'done']);
  assert.equal(items[0].time, '14:30');
  assert.equal(items.find((i) => i.id === 'old')?.overdue, true);
  assert.equal(items.at(-1)?.done, true);
});

test('today: completed tasks follow the 04:00 day boundary', () => {
  const tasks = [
    { id: 'night', title: '凌晨做完', status: 'completed' as const, completedAt: local('2026-12-28', '01:00') },
    { id: 'prev', title: '前一天凌晨做完', status: 'completed' as const, completedAt: local('2026-12-27', '01:00') },
  ];
  assert.deepEqual(itemsOn('2026-12-27', { ...input, tasks, events: [] }).map((i) => i.id), ['night']);
});

test('tomorrow and later: multi-day events once, converted events not doubled', () => {
  assert.deepEqual(itemsAhead('2026-12-27', 1, 1, input).map((i) => i.id), ['trip', 'next']);
  const later = itemsAhead('2026-12-27', 2, 7, input).map((i) => i.id);
  assert.deepEqual(later, ['trip', 'conv']);
});

test('lunar dates, festivals and solar terms', () => {
  assert.equal(lunarDate('2026-12-27').label, '冬月十九');
  assert.equal(lunarDate('2026-12-27').year, '丙午马年');
  assert.equal(lunarDate('2025-07-30').label, '闰六月初六');
  assert.deepEqual(festivals('2026-02-16'), ['除夕']);
  assert.deepEqual(festivals('2026-02-17'), ['春节']);
  assert.deepEqual(festivals('2026-09-25'), ['中秋节']);
  assert.equal(solarTerm('2026-02-04'), '立春');
  assert.equal(solarTerm('2026-04-05'), '清明');
  assert.equal(solarTerm('2026-12-22'), '冬至');
  assert.equal(solarTerm('2027-03-21'), '春分');
  assert.equal(solarTerm('2026-12-23'), '');
});

test('every day of a year has a poem and a painting file', () => {
  for (let i = 0; i < 366; i += 1) {
    const key = new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10);
    assert.ok(poemFor(key));
    assert.ok(paintingFor(key));
  }
  for (const p of PAINTINGS) {
    assert.ok(existsSync(new URL(`../public/desk/paintings/cma-${p.id}.jpg`, import.meta.url)), String(p.id));
  }
  for (const p of POEMS) assert.equal(new Set(p.lines.map((l) => l.length)).size, 1, p.title);
});
