'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mergeInvites, cleanGid, instanceDate } = require('../outlook-invites.cjs');

const HEAD = '040000008200E00074C5B7101A82E008';
const TAIL = '8C95B47C8B1DDD01000000000000000010000000E695123517753C45BDA9D53476A2B737';
const OTHER = '61678EEAB17CDD0100000000000000001000000002B723E216BF584F9280628B597579D1';
/** id 的第 16–19 字节：年（2 字节）、月、日 */
const gid = (tail, date) => {
  if (!date) return HEAD + '00000000' + tail;
  const [y, m, d] = date.split('-').map(Number);
  const hex = (n, w) => n.toString(16).toUpperCase().padStart(w, '0');
  return HEAD + hex(y, 4) + hex(m, 2) + hex(d, 2) + tail;
};

const event = (over) => ({
  id: 'x',
  subject: 'PPT 14 & Architekten Daily',
  start: '2026-12-03T11:30:00',
  end: '2026-12-03T12:00:00',
  allDay: false,
  busy: 1,
  response: 3,
  meetingStatus: 3,
  gid: gid(TAIL),
  seq: 1,
  ...over,
});
const mail = (over) => ({
  kind: 'request',
  subject: 'Refinement',
  recurring: false,
  start: '2026-12-03T09:00:00',
  end: '2026-12-03T10:30:00',
  gid: gid(OTHER),
  seq: 2,
  received: '2026-12-01T08:26:27',
  ...over,
});
const WEEK = ['2026-11-30', '2026-12-07'];

test('cleanGid / instanceDate', () => {
  assert.equal(cleanGid(gid(TAIL, '2026-12-03')), gid(TAIL));
  assert.equal(instanceDate(gid(TAIL, '2026-12-03')), '2026-12-03');
  assert.equal(instanceDate(gid(TAIL)), null);
  assert.equal(cleanGid('nope'), null);
  assert.equal(instanceDate(undefined), null);
});

test('an unanswered invite missing from the calendar is added as tentative', () => {
  const { events } = mergeInvites([], [mail()], ...WEEK);
  assert.equal(events.length, 1);
  assert.deepEqual(
    { subject: events[0].subject, start: events[0].start, busy: events[0].busy, response: events[0].response, invite: events[0].invite },
    { subject: 'Refinement', start: '2026-12-03T09:00:00', busy: 1, response: 5, invite: 'new' },
  );
});

test('an invite the calendar already has (same or newer sequence) is ignored', () => {
  const cal = [event({ gid: gid(OTHER), seq: 2, subject: 'Refinement', start: '2026-12-03T09:00:00', end: '2026-12-03T10:30:00' })];
  const { events } = mergeInvites(cal, [mail({ seq: 2 }), mail({ seq: 1, start: '2026-12-02T09:00:00' })], ...WEEK);
  assert.equal(events.length, 1);
  assert.equal(events[0].invite, undefined);
});

test('a newer update replaces the old calendar version', () => {
  const cal = [event({ gid: gid(OTHER), seq: 1, subject: 'Refinement', start: '2026-12-02T09:00:00', end: '2026-12-02T10:00:00' })];
  const { events } = mergeInvites(cal, [mail({ seq: 2 })], ...WEEK);
  assert.equal(events.length, 1);
  assert.equal(events[0].start, '2026-12-03T09:00:00');
  assert.equal(events[0].invite, 'new');
});

test('a cancel for one occurrence cancels only that day', () => {
  const cal = [
    event({ start: '2026-12-02T11:30:00', end: '2026-12-02T12:00:00' }),
    event(),
  ];
  const cancel = mail({ kind: 'canceled', recurring: true, gid: gid(TAIL, '2026-12-03'), seq: 3, start: '2026-12-03T11:30:00', end: '2026-12-03T12:00:00' });
  const { events } = mergeInvites(cal, [cancel], ...WEEK);
  assert.equal(events.find((e) => e.start.startsWith('2026-12-02')).meetingStatus, 3);
  const canceled = events.find((e) => e.start.startsWith('2026-12-03'));
  assert.equal(canceled.meetingStatus, 5);
  assert.equal(canceled.invite, 'canceled');
});

test('an older cancel does not cancel a newer calendar version', () => {
  const cancel = mail({ kind: 'canceled', gid: gid(TAIL, '2026-12-03'), seq: 1 });
  const { events } = mergeInvites([event({ seq: 2 })], [cancel], ...WEEK);
  assert.equal(events[0].meetingStatus, 3);
});

test('a series cancel cancels every occurrence of the series', () => {
  const cal = [event({ start: '2026-12-01T11:30:00', end: '2026-12-01T12:00:00' }), event()];
  const cancel = mail({ kind: 'canceled', recurring: true, gid: gid(TAIL), seq: 4, start: '2026-01-01T00:00:00', end: '2027-01-01T00:00:00' });
  const { events } = mergeInvites(cal, [cancel], ...WEEK);
  assert.ok(events.every((e) => e.meetingStatus === 5));
});

test('a moved occurrence replaces the original occurrence of that day', () => {
  const cal = [event()];
  const moved = mail({ recurring: true, gid: gid(TAIL, '2026-12-03'), seq: 2, subject: 'PPT 14 & Architekten Daily', start: '2026-12-03T14:00:00', end: '2026-12-03T14:30:00' });
  const { events } = mergeInvites(cal, [moved], ...WEEK);
  assert.equal(events.length, 1);
  assert.equal(events[0].start, '2026-12-03T14:00:00');
  assert.equal(events[0].invite, 'new');
});

test('mails are applied oldest sequence first: a later re-invite beats an earlier cancel', () => {
  const cancel = mail({ kind: 'canceled', seq: 3 });
  const reinvite = mail({ seq: 4 });
  const { events } = mergeInvites([], [reinvite, cancel], ...WEEK);
  assert.equal(events.length, 1);
  assert.equal(events[0].meetingStatus, 3);
});

test('invites outside the range are dropped', () => {
  const { events } = mergeInvites([], [mail({ start: '2026-12-08T09:00:00', end: '2026-12-08T10:00:00' })], ...WEEK);
  assert.equal(events.length, 0);
});

test('unresolved: a series request missing from the calendar, unless canceled later', () => {
  const series = mail({ recurring: true, gid: gid(OTHER), seq: 1, subject: 'Collab Area Retro', inCalendar: false });
  assert.deepEqual(mergeInvites([], [series], ...WEEK).unresolvedInvites, ['Collab Area Retro']);
  assert.deepEqual(mergeInvites([], [{ ...series, inCalendar: true }], ...WEEK).unresolvedInvites, []);
  const seriesCancel = mail({ kind: 'canceled', recurring: true, gid: gid(OTHER), seq: 2 });
  assert.deepEqual(mergeInvites([], [series, seriesCancel], ...WEEK).unresolvedInvites, []);
  // 只取消了一次发生项，系列还在
  const instanceCancel = mail({ kind: 'canceled', recurring: true, gid: gid(OTHER, '2026-12-01'), seq: 2 });
  assert.deepEqual(mergeInvites([], [series, instanceCancel], ...WEEK).unresolvedInvites, ['Collab Area Retro']);
});

test('bad input is tolerated', () => {
  assert.deepEqual(mergeInvites(undefined, undefined, ...WEEK), { events: [], unresolvedInvites: [] });
  const { events } = mergeInvites([event({ gid: '' })], [mail({ gid: 'zz' }), null, mail({ kind: 'other' })], ...WEEK);
  assert.equal(events.length, 1);
});
