// vtime 清单：把 Outlook 会议和番茄钟记录按“天 × vtime 分类”汇总成小时数，
// 用户照着填进 vtime（vtime 的登录被公司条件访问限制，应用不能直接提交）。
//
// 计时规则：
// - 会议按开始时间排序，同一天里已经被前面会议占用的时段不重复计（重叠只算一次）。
// - 番茄钟按任务类型归类；和会议重叠的那部分时间从番茄钟里扣掉（会议优先）。
// - 拒绝 / 已取消 / “空闲” / 全天的日历条目不计。
// - 用户手动标成“不计入”的会议（按标题）不计时，也不占时段，和它重叠的会议照常算。
import type { OutlookEvent } from '../pet/petAPI';
import { readStoredList } from './services/storedList';
import { isKnownTaskType } from './taskTypes';

export type VtimeCategory = string;

/** 默认规则：从上往下第一个匹配的生效，对会议标题做不区分大小写的正则匹配。 */
export const MEETING_RULES: { category: VtimeCategory; patterns: RegExp[] }[] = [
  { category: 'Firmenversammlung', patterns: [/firm(a|en)\s*-?\s*versammlung/i] },
  {
    category: 'Sprint Orga',
    patterns: [/refinement/i, /daily/i, /abteilungs?\s*-?\s*versammlung/i, /^AV\b/i, /retro/i, /\bplanning\b/i, /kapa-?\s*planung/i, /^review\b/i],
  },
  { category: '03_Sonstiges', patterns: [/collab\s*update/i] },
  { category: '05_Chapter-Arbeit', patterns: [/chapter/i] },
  { category: '04_Meetings', patterns: [/collab\s*forum/i] },
];
export const MEETING_FALLBACK: VtimeCategory = '04_Meetings';

/** 用户手动给某个会议标题指定的分类（同名的周期会议一起生效）。 */
const OVERRIDES_KEY = 'vtimeMeetingOverrides';
/** 手动指定里表示“不计入”的值（不是任务类型名）。 */
export const MEETING_IGNORED = '__ignore__';

export function normalizeSubject(subject: string): string {
  return subject.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function loadMeetingOverrides(): Record<string, string> {
  try {
    const raw = JSON.parse(localStorage.getItem(OVERRIDES_KEY) || '{}');
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch {
    return {};
  }
}

export function setMeetingOverride(subject: string, category: string | null): void {
  const all = loadMeetingOverrides();
  const key = normalizeSubject(subject);
  if (category) all[key] = category;
  else delete all[key];
  try {
    localStorage.setItem(OVERRIDES_KEY, JSON.stringify(all));
  } catch {
    /* 存不下就只在本次生效 */
  }
}

/** 任务类型改名时，手动指定到旧名字的会议也跟着改。 */
export function renameMeetingOverrideCategory(from: string, to: string): void {
  const all = loadMeetingOverrides();
  let changed = false;
  for (const k of Object.keys(all)) {
    if (all[k] === from) {
      all[k] = to;
      changed = true;
    }
  }
  if (!changed) return;
  try {
    localStorage.setItem(OVERRIDES_KEY, JSON.stringify(all));
  } catch {
    /* ignore */
  }
}

export type MeetingMatch = { category: string; how: 'override' | 'rule' | 'fallback' | 'ignored' };

export function classifyMeeting(subject: string, overrides: Record<string, string>): MeetingMatch {
  const override = overrides[normalizeSubject(subject)];
  if (override === MEETING_IGNORED) return { category: '', how: 'ignored' };
  if (override && isKnownTaskType(override)) return { category: override, how: 'override' };
  for (const rule of MEETING_RULES) {
    if (rule.patterns.some(p => p.test(subject))) return { category: rule.category, how: 'rule' };
  }
  return { category: MEETING_FALLBACK, how: 'fallback' };
}

export type SkipReason = 'declined' | 'canceled' | 'free' | 'allDay';

export function skipReason(e: OutlookEvent): SkipReason | null {
  if (e.meetingStatus === 5 || e.meetingStatus === 7 || /^(abgesagt|canceled|cancelled|已取消)\s*:/i.test(e.subject)) return 'canceled';
  if (e.response === 4) return 'declined';
  if (e.allDay) return 'allDay';
  if (e.busy === 0) return 'free';
  return null;
}

export const SKIP_LABELS: Record<SkipReason, string> = {
  declined: '已拒绝',
  canceled: '已取消',
  free: '空闲',
  allDay: '全天',
};

// ---------- 数据读取 ----------

interface StoredSession {
  id?: string;
  startTime?: string;
  endTime?: string;
  duration?: number;
  taskId?: string | null;
  summary?: string;
}

interface StoredTask {
  id: string;
  title?: string;
  type?: string;
}

export function readSessions(): StoredSession[] {
  return readStoredList<StoredSession>('tomatoSessions');
}

export function readTaskIndex(): Map<string, StoredTask> {
  return new Map(readStoredList<StoredTask>('tasks').filter(t => t && t.id).map(t => [t.id, t]));
}

// ---------- 汇总 ----------

export interface CellItem {
  source: 'meeting' | 'pomodoro';
  title: string;
  /** 'HH:mm-HH:mm' */
  time: string;
  minutes: number;
  /** 会议：是否只是落到默认分类；番茄钟：任务 id */
  fallback?: boolean;
  taskId?: string | null;
  /** 和别的条目重叠被扣掉的分钟数 */
  deducted?: number;
}

export interface UnassignedPomodoro {
  date: string;
  time: string;
  minutes: number;
  taskId: string | null;
  title: string;
  type?: string;
}

export interface SkippedMeeting {
  date: string;
  time: string;
  subject: string;
  reason: SkipReason;
  /** 日历里还在，是收件箱里的取消邮件把它取消的 */
  canceledByMail?: boolean;
}

export interface MeetingRow {
  date: string;
  time: string;
  subject: string;
  minutes: number;
  match: MeetingMatch;
  /** 没答复的会议邀请（日历里还没有，按收件箱里的邀请算） */
  invite?: boolean;
}

export interface VtimeSummary {
  days: string[];
  /** category → dateKey → minutes */
  grid: Map<string, Map<string, number>>;
  /** `${category}|${date}` → items */
  items: Map<string, CellItem[]>;
  meetings: MeetingRow[];
  skipped: SkippedMeeting[];
  unassigned: UnassignedPomodoro[];
}

type Interval = [number, number];

const pad = (n: number) => String(n).padStart(2, '0');
const hhmm = (t: number) => {
  const d = new Date(t);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const dateKeyOf = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const dayBounds = (key: string): Interval => {
  const [y, m, d] = key.split('-').map(Number);
  return [new Date(y, m - 1, d).getTime(), new Date(y, m - 1, d + 1).getTime()];
};

/** 在 covered（已排序、不重叠）之外的长度。 */
function uncoveredLength([a, b]: Interval, covered: Interval[]): number {
  let len = b - a;
  for (const [c, d] of covered) {
    const lo = Math.max(a, c);
    const hi = Math.min(b, d);
    if (hi > lo) len -= hi - lo;
  }
  return Math.max(0, len);
}

function addCovered(covered: Interval[], [a, b]: Interval): Interval[] {
  const all = [...covered, [a, b] as Interval].sort((x, y) => x[0] - y[0]);
  const out: Interval[] = [];
  for (const iv of all) {
    const last = out[out.length - 1];
    if (last && iv[0] <= last[1]) last[1] = Math.max(last[1], iv[1]);
    else out.push([iv[0], iv[1]]);
  }
  return out;
}

const MIN = 60_000;

export function summarize(
  days: string[],
  events: OutlookEvent[],
  sessions: StoredSession[],
  tasks: Map<string, StoredTask>,
  overrides: Record<string, string>,
): VtimeSummary {
  const daySet = new Set(days);
  const grid = new Map<string, Map<string, number>>();
  const items = new Map<string, CellItem[]>();
  const meetings: MeetingRow[] = [];
  const skipped: SkippedMeeting[] = [];
  const unassigned: UnassignedPomodoro[] = [];

  const add = (category: string, date: string, minutes: number, item: CellItem) => {
    if (minutes <= 0) return;
    let row = grid.get(category);
    if (!row) grid.set(category, (row = new Map()));
    row.set(date, (row.get(date) || 0) + minutes);
    const key = `${category}|${date}`;
    const list = items.get(key) || [];
    list.push(item);
    items.set(key, list);
  };

  // 会议：按天切开（跨零点的会议分到两天），已占用时段不重复计
  const coveredByDay = new Map<string, Interval[]>();
  const sortedEvents = [...events].sort((a, b) => a.start.localeCompare(b.start));
  for (const e of sortedEvents) {
    const start = new Date(e.start).getTime();
    const end = new Date(e.end).getTime();
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    const reason = skipReason(e);
    if (reason) {
      const date = dateKeyOf(start);
      if (daySet.has(date)) {
        skipped.push({
          date,
          time: `${hhmm(start)}-${hhmm(end)}`,
          subject: e.subject,
          reason,
          canceledByMail: e.invite === 'canceled' || undefined,
        });
      }
      continue;
    }
    const match = classifyMeeting(e.subject, overrides);
    for (const date of days) {
      const [d0, d1] = dayBounds(date);
      const a = Math.max(start, d0);
      const b = Math.min(end, d1);
      if (b <= a) continue;
      const time = `${hhmm(a)}-${hhmm(b)}`;
      // 不计入：只列出来（好改回去），不计时也不占时段
      if (match.how === 'ignored') {
        meetings.push({ date, time, subject: e.subject, minutes: 0, match, invite: e.invite === 'new' || undefined });
        continue;
      }
      const covered = coveredByDay.get(date) || [];
      const ms = uncoveredLength([a, b], covered);
      coveredByDay.set(date, addCovered(covered, [a, b]));
      const minutes = Math.round(ms / MIN);
      const full = Math.round((b - a) / MIN);
      meetings.push({ date, time, subject: e.subject, minutes, match, invite: e.invite === 'new' || undefined });
      add(match.category, date, minutes, {
        source: 'meeting',
        title: e.subject,
        time,
        minutes,
        fallback: match.how === 'fallback',
        deducted: full - minutes || undefined,
      });
    }
  }

  // 番茄钟：只计实际专注分钟（duration，不含暂停），扣掉和会议重叠的部分
  for (const s of sessions) {
    const start = s.startTime ? new Date(s.startTime).getTime() : NaN;
    const end = s.endTime ? new Date(s.endTime).getTime() : NaN;
    const worked = Math.max(0, Math.round(Number(s.duration) || 0));
    if (!Number.isFinite(start) || !Number.isFinite(end) || worked <= 0) continue;
    const date = dateKeyOf(start);
    if (!daySet.has(date)) continue;
    const covered = coveredByDay.get(date) || [];
    const span = Math.max(0, end - start);
    const overlapMin = Math.round((span - uncoveredLength([start, end], covered)) / MIN);
    const minutes = Math.max(0, worked - overlapMin);
    const task = s.taskId ? tasks.get(s.taskId) : undefined;
    const title = task?.title || (s.taskId ? '（任务已删除）' : '（没有关联任务）');
    const time = `${hhmm(start)}-${hhmm(end)}`;
    if (!task || !isKnownTaskType(task.type)) {
      if (minutes > 0) unassigned.push({ date, time, minutes, taskId: s.taskId || null, title, type: task?.type });
      continue;
    }
    add(task.type as string, date, minutes, {
      source: 'pomodoro',
      title,
      time,
      minutes,
      taskId: task.id,
      deducted: worked - minutes || undefined,
    });
  }

  return { days, grid, items, meetings, skipped, unassigned };
}

// ---------- 显示 ----------

export type RoundingMode = 'quarter' | 'tenth' | 'exact';

export const ROUNDING_LABELS: Record<RoundingMode, string> = {
  quarter: '0.25 h',
  tenth: '0.1 h',
  exact: '不取整',
};

export function formatHours(minutes: number, mode: RoundingMode): string {
  if (minutes <= 0) return '';
  const h = minutes / 60;
  if (mode === 'quarter') return String(Math.round(h * 4) / 4);
  if (mode === 'tenth') return String(Math.round(h * 10) / 10);
  return h.toFixed(2).replace(/\.?0+$/, '');
}

export function formatHm(minutes: number): string {
  const m = Math.round(minutes);
  return `${Math.floor(m / 60)}:${pad(m % 60)}`;
}

/** 本周一（本地日期）。 */
export function mondayOf(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const offset = (date.getDay() + 6) % 7;
  date.setDate(date.getDate() - offset);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
