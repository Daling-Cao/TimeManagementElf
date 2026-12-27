// 台历上某一天要列出的事项：今天 / 明天 / 之后几天。纯函数，node --test 也直接运行，
// 所以这里只能引入没有依赖的模块（要带 .ts 后缀）。
import { planDayKey } from '../core/dayKey.ts';

export interface AgendaTask {
  id: string;
  title: string;
  status: 'pending' | 'in_progress' | 'completed';
  dueDate?: string;
  completedAt?: string;
  calendarId?: string;
  sourceEventId?: string;
}

export interface AgendaEvent {
  id: string;
  calendarId: string;
  title: string;
  /** 全天：'YYYY-MM-DD'；否则 ISO 时间。 */
  start: string;
  /** 全天：结束日期（不含当天）；否则 ISO 时间。 */
  end: string;
  allDay: boolean;
  location?: string;
}

export interface AgendaItem {
  kind: 'event' | 'task';
  id: string;
  title: string;
  date: string;
  /** 定时日程的开始时间 'HH:mm'。 */
  time?: string;
  calendarId?: string;
  done?: boolean;
  overdue?: boolean;
  location?: string;
}

export interface AgendaInput {
  tasks: AgendaTask[];
  events: AgendaEvent[];
  /** 今天的规划顺序（任务 id）。 */
  planIds: string[];
  today: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

function dateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function shiftDay(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number);
  return dateKey(new Date(y, m - 1, d + days, 12));
}

function eventItem(event: AgendaEvent, day: string): AgendaItem | null {
  const base = {
    kind: 'event' as const,
    id: event.id,
    title: event.title || '（无标题）',
    date: day,
    calendarId: event.calendarId,
    location: event.location,
  };
  if (event.allDay) {
    const end = event.end > event.start ? event.end : shiftDay(event.start, 1);
    return event.start <= day && day < end ? base : null;
  }
  const start = new Date(event.start);
  if (Number.isNaN(start.getTime())) return null;
  const rawEnd = new Date(event.end);
  // 结束时间不含在内：到零点结束的会议不算到第二天
  const last = rawEnd.getTime() > start.getTime() ? new Date(rawEnd.getTime() - 1) : start;
  const first = dateKey(start);
  if (day < first || day > dateKey(last)) return null;
  return day === first ? { ...base, time: `${pad(start.getHours())}:${pad(start.getMinutes())}` } : base;
}

/** 某天的外部日历日程：全天的在前，其余按开始时间。已经转成任务的不重复列。 */
export function eventsOn(day: string, input: AgendaInput): AgendaItem[] {
  const converted = new Set(input.tasks.map((t) => t.sourceEventId).filter(Boolean));
  return input.events
    .filter((e) => !converted.has(e.id))
    .map((e) => eventItem(e, day))
    .filter((item): item is AgendaItem => item !== null)
    .sort((a, b) => (a.time ?? '').localeCompare(b.time ?? '') || a.title.localeCompare(b.title, 'zh'));
}

/**
 * 某天的任务。今天：规划里的、到期或过期的、进行中的，以及今天刚完成的；
 * 其他日子：计划日期正好是那天的。
 */
export function tasksOn(day: string, input: AgendaInput): AgendaItem[] {
  const isToday = day === input.today;
  const order = new Map(input.planIds.map((id, i) => [id, i]));
  const picked = input.tasks.filter((t) => {
    if (!isToday) return t.dueDate === day;
    if (t.status === 'completed') {
      // “今天”到凌晨 4 点才翻页，完成时间也要按同样的分界算
      return !!t.completedAt && planDayKey(new Date(t.completedAt)) === day;
    }
    return order.has(t.id) || t.status === 'in_progress' || (!!t.dueDate && t.dueDate <= day);
  });
  const rank = (t: AgendaTask) => (t.status === 'completed' ? 1e6 : 0) + (isToday ? (order.get(t.id) ?? 1e5) : 0);
  return picked
    .sort((a, b) => rank(a) - rank(b))
    .map((t) => ({
      kind: 'task' as const,
      id: t.id,
      title: t.title,
      date: day,
      calendarId: t.calendarId,
      done: t.status === 'completed',
      overdue: t.status !== 'completed' && !!t.dueDate && t.dueDate < input.today,
    }));
}

export function itemsOn(day: string, input: AgendaInput): AgendaItem[] {
  return [...eventsOn(day, input), ...tasksOn(day, input)];
}

/** day 之后第 from..to 天的事项（按日期排）。 */
export function itemsAhead(day: string, from: number, to: number, input: AgendaInput): AgendaItem[] {
  const out: AgendaItem[] = [];
  const seen = new Set<string>();
  for (let i = from; i <= to; i += 1) {
    for (const item of itemsOn(shiftDay(day, i), input)) {
      // 跨多天的日程只列一次
      const key = `${item.kind}:${item.id}`;
      if (seen.has(key) || item.done) continue;
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}
