// 桌面台历：一天一页。日期与农历、一幅画、一首诗，加上当天 / 明天 / 之后几天的事项。
// 数据直接读主窗口写在 localStorage 里的任务和日历（同源，改动会收到 storage 事件）。
import { useEffect, useState } from 'react';
import { loadCalendars, loadVisibleEvents, taskCalendarId } from '../core/calendars';
import { planDayKey } from '../core/dayKey';
import { readStoredList } from '../core/services/storedList';
import { readTasks } from '../core/taskStorage';
import { itemsAhead, itemsOn, shiftDay, type AgendaInput, type AgendaItem } from './agenda';
import { paintingFor, poemFor } from './daily';
import { festivals, lunarDate } from './lunar';
import WeatherBadge from './WeatherBadge';

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

function todayPlanIds(today: string): string[] {
  try {
    const plan = JSON.parse(localStorage.getItem('dailyPlan') || 'null');
    return plan?.date === today && Array.isArray(plan.taskIds) ? plan.taskIds : [];
  } catch {
    return [];
  }
}

function load() {
  const today = planDayKey();
  const calendars = loadCalendars();
  const visible = new Set(calendars.filter((c) => c.visible).map((c) => c.id));
  const input: AgendaInput = {
    today,
    planIds: todayPlanIds(today),
    events: loadVisibleEvents(calendars),
    tasks: readTasks()
      .filter((t) => typeof t.title === 'string' && visible.has(taskCalendarId(t, calendars)))
      .map((t) => ({ ...t, calendarId: taskCalendarId(t, calendars) })),
  };
  // 没有导入日历、也没有任务时给一句引导
  const empty = input.events.length === 0 && readStoredList('tasks').length === 0;
  return { input, empty, colors: new Map(calendars.map((c) => [c.id, c.color])) };
}

function useAgendaData() {
  const [data, setData] = useState(load);
  useEffect(() => {
    const reload = () => setData(load());
    window.addEventListener('storage', reload);
    // 跨天（凌晨 4 点）和睡眠唤醒后也要翻到新的一页
    const timer = window.setInterval(reload, 30_000);
    return () => {
      window.removeEventListener('storage', reload);
      window.clearInterval(timer);
    };
  }, []);
  return data;
}

function dayLabel(date: string, base: string): string {
  if (date === shiftDay(base, 1)) return '明天';
  const [y, m, d] = date.split('-').map(Number);
  return `周${WEEKDAYS[new Date(y, m - 1, d, 12).getDay()]} ${m}/${d}`;
}

function Item({ item, color, label }: { item: AgendaItem; color?: string; label?: string }) {
  const route = item.kind === 'task' ? `/tasks?open=${encodeURIComponent(item.id)}` : '/calendar';
  return (
    <li>
      <button
        type="button"
        className={`item ${item.kind}${item.done ? ' done' : ''}`}
        title={item.location ? `${item.title}\n📍 ${item.location}` : item.title}
        onClick={() => window.deskAPI?.open(route)}
      >
        <span className="dot" style={{ color }} aria-hidden="true">
          {item.kind === 'event' ? '●' : item.done ? '☑' : '☐'}
        </span>
        {label && <span className="when">{label}</span>}
        {item.time && <span className="when">{item.time}</span>}
        <span className="text">{item.title}</span>
        {item.overdue && <span className="late">逾期</span>}
      </button>
    </li>
  );
}

export default function DeskCalendar() {
  const { input, empty, colors } = useAgendaData();
  // 翻页：相对今天的偏移天数
  const [offset, setOffset] = useState(0);
  // 事项列表默认收起；展开状态由主进程记住（窗口高度跟着变）
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    void window.deskAPI?.getExpanded().then(setExpanded);
  }, []);
  const toggle = () => {
    void window.deskAPI?.setExpanded(!expanded).then(setExpanded);
  };
  const day = shiftDay(input.today, offset);
  const [year, month, date] = day.split('-').map(Number);
  const weekday = new Date(year, month - 1, date, 12).getDay();
  const lunar = lunarDate(day);
  const marks = festivals(day);
  const poem = poemFor(day);
  const painting = paintingFor(day);

  const todays = itemsOn(day, input);
  const tomorrow = itemsAhead(day, 1, 1, input);
  const later = itemsAhead(day, 2, 7, input).filter((i) => !tomorrow.some((t) => t.id === i.id && t.kind === i.kind));
  const item = (i: AgendaItem, label?: string) => (
    <Item key={`${i.kind}:${i.id}`} item={i} label={label} color={colors.get(i.calendarId ?? '')} />
  );

  return (
    <div
      className="desk"
      onContextMenu={(e) => {
        e.preventDefault();
        window.deskAPI?.menu();
      }}
    >
      <div className="binding" aria-hidden="true">
        <i />
        <i />
      </div>

      <div className="page" key={day}>
        <header className={weekday === 0 || weekday === 6 ? 'weekend' : ''}>
          <div className="num">{date}</div>
          <div className="meta">
            <div>
              {year}年{month}月 周{WEEKDAYS[weekday]}
            </div>
            <div className="lunar">
              {lunar.year} {lunar.label}
            </div>
            {marks.length > 0 && <div className="festival">{marks.join(' · ')}</div>}
          </div>
          <div className="side">
            <nav>
              <button type="button" title="上一页" onClick={() => setOffset(offset - 1)}>
                ‹
              </button>
              {offset !== 0 && (
                <button type="button" title="回到今天" onClick={() => setOffset(0)}>
                  今
                </button>
              )}
              <button type="button" title="下一页" onClick={() => setOffset(offset + 1)}>
                ›
              </button>
            </nav>
            <WeatherBadge day={day} today={input.today} />
          </div>
        </header>

        <figure title={`${painting.title} · ${painting.artist}\n克利夫兰艺术博物馆藏（CC0）`}>
          <img src={`./desk/paintings/cma-${painting.id}.jpg`} alt={painting.title} draggable={false} />
          <figcaption>
            {painting.title} · {painting.artist}
          </figcaption>
        </figure>

        <section className="poem">
          <h2>
            {poem.title.length > 9 ? `${poem.title.slice(0, 9)}…` : poem.title}
            <small>
              {poem.dynasty} · {poem.author}
            </small>
          </h2>
          <p>
            {poem.lines[0]}，{poem.lines[1]}。
          </p>
          <p>
            {poem.lines[2]}，{poem.lines[3]}。
          </p>
        </section>

        <button type="button" className="toggle" aria-expanded={expanded} onClick={toggle}>
          {expanded ? '收起事项 ▴' : `${offset === 0 ? '今日' : '当日'} ${todays.filter((i) => !i.done).length} 件事 ▾`}
        </button>

        {expanded && (
          <div className="agenda">
            <h3>{offset === 0 ? '今日' : '当日'}</h3>
            {todays.length > 0 ? (
              <ul>{todays.map((i) => item(i))}</ul>
            ) : (
              <p className="none">{empty ? '还没有事项。在「日历」页导入或添加后会显示在这里。' : '无事，宜喝茶。'}</p>
            )}
            {tomorrow.length > 0 && (
              <>
                <h3>{offset === 0 ? '明日' : '次日'}</h3>
                <ul>{tomorrow.map((i) => item(i))}</ul>
              </>
            )}
            {later.length > 0 && (
              <>
                <h3>往后几天</h3>
                <ul>{later.map((i) => item(i, dayLabel(i.date, day)))}</ul>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
