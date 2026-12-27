import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { OutlookEvent } from '../pet/petAPI';
import { openDailyPlanner } from '../core/dailyPlan';
import { openTaskSearch } from '../core/taskSearch';
import { addDays, todayKey, weekdayLabel } from '../core/schedule';
import { useTaskTypes } from '../core/taskTypes';
import {
  ROUNDING_LABELS,
  SKIP_LABELS,
  formatHm,
  formatHours,
  loadMeetingOverrides,
  MEETING_IGNORED,
  mondayOf,
  readSessions,
  readTaskIndex,
  setMeetingOverride,
  summarize,
  type CellItem,
  type RoundingMode,
} from '../core/vtime';
import UiThemeSwitcher from '../components/UiThemeSwitcher';

const ROUNDING_KEY = 'vtimeRounding';
const OUTLOOK_REFRESH_MS = 5 * 60_000;
const LOCAL_REFRESH_MS = 30_000;

type OutlookState =
  | { status: 'unavailable' }
  | { status: 'loading'; events: OutlookEvent[] }
  | { status: 'ok'; events: OutlookEvent[]; at: number; unresolvedInvites: string[]; connected: boolean }
  | { status: 'error'; events: OutlookEvent[]; error: string };

function readRounding(): RoundingMode {
  try {
    const v = localStorage.getItem(ROUNDING_KEY);
    if (v === 'quarter' || v === 'tenth' || v === 'exact') return v;
  } catch {
    /* 默认 */
  }
  return 'quarter';
}

const navLink: CSSProperties = { color: 'var(--tm-muted)', textDecoration: 'none' };
const card: CSSProperties = {
  background: 'var(--tm-surface)',
  borderRadius: 'var(--tm-r-lg)',
  boxShadow: 'var(--tm-shadow-sm)',
  border: '1px solid var(--tm-border)',
  padding: 20,
  marginBottom: 24,
};
const th: CSSProperties = {
  padding: '8px 10px',
  fontSize: 13,
  fontWeight: 600,
  color: 'var(--tm-text-2)',
  borderBottom: '1px solid var(--tm-border)',
  textAlign: 'center',
  whiteSpace: 'nowrap',
};
const smallBtn: CSSProperties = {
  padding: '6px 12px',
  border: '1px solid var(--tm-border-strong)',
  borderRadius: 'var(--tm-r-sm)',
  background: 'var(--tm-surface)',
  color: 'var(--tm-text)',
  cursor: 'pointer',
  fontSize: 13,
};

export default function VtimePage() {
  const [weekStart, setWeekStart] = useState(() => mondayOf(todayKey()));
  const [rounding, setRounding] = useState<RoundingMode>(readRounding);
  const [outlook, setOutlook] = useState<OutlookState>(() =>
    window.outlookAPI ? { status: 'loading', events: [] } : { status: 'unavailable' },
  );
  const [localTick, setLocalTick] = useState(0);
  const [overrides, setOverrides] = useState(loadMeetingOverrides);
  const [selected, setSelected] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const allDays = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);

  const loadOutlook = useCallback(async () => {
    const api = window.outlookAPI;
    if (!api) return;
    setOutlook(prev => ({ status: 'loading', events: 'events' in prev ? prev.events : [] }));
    const res = await api.getEvents(weekStart, addDays(weekStart, 6));
    setOutlook(prev =>
      res.ok
        ? { status: 'ok', events: res.events, at: Date.now(), unresolvedInvites: res.unresolvedInvites || [], connected: res.connected !== false }
        : { status: 'error', events: 'events' in prev ? prev.events : [], error: res.error },
    );
  }, [weekStart]);

  // 换周时清空旧数据再读；之后每 5 分钟刷新一次 Outlook
  useEffect(() => {
    if (!window.outlookAPI) return;
    setOutlook({ status: 'loading', events: [] });
    void loadOutlook();
    const timer = window.setInterval(() => void loadOutlook(), OUTLOOK_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [loadOutlook]);

  // 番茄钟记录在本地：定时、切回窗口或别处写入时重新统计
  useEffect(() => {
    const bump = () => setLocalTick(t => t + 1);
    const timer = window.setInterval(bump, LOCAL_REFRESH_MS);
    window.addEventListener('focus', bump);
    window.addEventListener('storage', bump);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', bump);
      window.removeEventListener('storage', bump);
    };
  }, []);

  const taskTypes = useTaskTypes();
  const events = 'events' in outlook ? outlook.events : [];
  const summary = useMemo(
    () => summarize(allDays, events, readSessions(), readTaskIndex(), overrides),
    // localTick 触发重新读取 localStorage
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allDays, events, overrides, localTick, taskTypes],
  );

  // 行顺序跟任务类型列表一致；会议规则落到已从列表删掉的分类时排在最后，不丢时间
  const categories = [...taskTypes, ...[...summary.grid.keys()].filter(c => !taskTypes.includes(c))];
  const days = allDays.filter((d, i) => i < 5 || categories.some(c => (summary.grid.get(c)?.get(d) || 0) > 0));
  const rows = categories.filter(c => days.some(d => (summary.grid.get(c)?.get(d) || 0) > 0));
  const shown = (minutes: number) => Number(formatHours(minutes, rounding) || 0);
  const dayTotal = (d: string) => rows.reduce((sum, c) => sum + shown(summary.grid.get(c)?.get(d) || 0), 0);
  const today = todayKey();

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied(c => (c === key ? null : c)), 1200);
    } catch {
      /* 剪贴板不可用时只选中单元格 */
    }
  };

  const changeRounding = (mode: RoundingMode) => {
    setRounding(mode);
    try {
      localStorage.setItem(ROUNDING_KEY, mode);
    } catch {
      /* 只在本次生效 */
    }
  };

  const changeMeetingCategory = (subject: string, category: string) => {
    setMeetingOverride(subject, category === '__rule' ? null : category);
    setOverrides(loadMeetingOverrides());
  };

  const selectedItems: CellItem[] = selected ? summary.items.get(selected) || [] : [];
  const [selCategory, selDate] = selected ? selected.split('|') : ['', ''];
  const fallbackCount = summary.meetings.filter(m => m.match.how === 'fallback').length;
  const unassignedMinutes = summary.unassigned.reduce((s, u) => s + u.minutes, 0);

  return (
    <div style={{ minHeight: '100vh', backgroundColor: 'var(--tm-bg)', padding: '20px' }}>
      <header
        style={{
          backgroundColor: 'var(--tm-surface)',
          boxShadow: 'var(--tm-shadow-sm)',
          borderBottom: '1px solid var(--tm-border)',
          padding: '16px 0',
          marginBottom: '32px',
        }}
      >
        <div style={{ maxWidth: '80rem', margin: '0 auto', padding: '0 16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h1 style={{ fontSize: '24px', fontWeight: 'bold', color: 'var(--tm-primary)' }}>时间管理小精灵</h1>
            <nav style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
              <a href="#/tasks" style={navLink}>任务列表</a>
              <a href="#/tomato" style={navLink}>番茄钟</a>
              <a href="#/calendar" style={navLink}>日历</a>
              <a href="#/statistics" style={navLink}>统计</a>
              <a href="#/vtime" style={{ ...navLink, color: 'var(--tm-primary)', fontWeight: 500 }}>vtime</a>
              {window.figuresAPI && (
                <a href="#/figures" style={navLink}>角色</a>
              )}
              <a href="#" onClick={(e) => { e.preventDefault(); openDailyPlanner(); }} style={navLink}>📅 规划今天</a>
              <a href="#" onClick={(e) => { e.preventDefault(); openTaskSearch(); }} style={navLink}>🔍 搜索</a>
              <UiThemeSwitcher />
            </nav>
          </div>
        </div>
      </header>

      <main style={{ maxWidth: '80rem', margin: '0 auto', padding: '0 16px' }}>
        <section style={card}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', marginBottom: 16 }}>
            <h2 style={{ fontSize: 18, fontWeight: 600, color: 'var(--tm-text)', margin: 0, flex: 1, minWidth: 200 }}>
              ⏱️ vtime 清单 · {weekStart.slice(5)} – {addDays(weekStart, 6).slice(5)}
            </h2>
            <button style={smallBtn} onClick={() => { setSelected(null); setWeekStart(addDays(weekStart, -7)); }}>← 上周</button>
            <button style={smallBtn} onClick={() => { setSelected(null); setWeekStart(mondayOf(todayKey())); }}>本周</button>
            <button style={smallBtn} onClick={() => { setSelected(null); setWeekStart(addDays(weekStart, 7)); }}>下周 →</button>
            <select
              value={rounding}
              onChange={(e) => changeRounding(e.target.value as RoundingMode)}
              title="每个格子的取整方式"
              style={{ ...smallBtn, cursor: 'pointer' }}
            >
              {(Object.keys(ROUNDING_LABELS) as RoundingMode[]).map(m => (
                <option key={m} value={m}>取整：{ROUNDING_LABELS[m]}</option>
              ))}
            </select>
            {window.outlookAPI && (
              <button style={smallBtn} onClick={() => void loadOutlook()} disabled={outlook.status === 'loading'}>
                {outlook.status === 'loading' ? '读取 Outlook…' : '🔄 刷新 Outlook'}
              </button>
            )}
          </div>

          <p style={{ fontSize: 13, color: 'var(--tm-muted)', margin: '0 0 12px' }}>
            {outlook.status === 'unavailable' && '网页版读不到 Outlook，这里只统计番茄钟。'}
            {outlook.status === 'ok' && `Outlook ${new Date(outlook.at).toLocaleTimeString().slice(0, 5)} 已读取，每 5 分钟刷新；番茄钟每 30 秒重新统计。`}
            {outlook.status === 'loading' && '正在读取 Outlook…'}
            {outlook.status === 'error' && <span style={{ color: 'var(--tm-danger)' }}>{outlook.error}</span>}
            {' '}点格子复制小时数，再到 vtime 里粘贴。会议重叠的时间只算一次，番茄钟和会议重叠的部分算给会议。
          </p>

          {outlook.status === 'ok' && !outlook.connected && (
            <p
              role="alert"
              style={{
                fontSize: 13,
                color: 'var(--tm-danger-strong)',
                background: 'var(--tm-danger-soft)',
                border: '1px solid var(--tm-danger-border)',
                borderRadius: 'var(--tm-r-md)',
                padding: '8px 12px',
                margin: '0 0 12px',
              }}
            >
              ⚠️ 经典版 Outlook 没连上服务器，读到的是本机旧的缓存：在新版 Outlook 或手机上删掉、改过的会议可能还在。稍后再点 🔄 刷新 Outlook。
            </p>
          )}

          {outlook.status === 'ok' && outlook.unresolvedInvites.length > 0 && (
            <p
              role="alert"
              style={{
                fontSize: 13,
                color: 'var(--tm-danger-strong)',
                background: 'var(--tm-danger-soft)',
                border: '1px solid var(--tm-danger-border)',
                borderRadius: 'var(--tm-r-md)',
                padding: '8px 12px',
                margin: '0 0 12px',
              }}
            >
              📨 收件箱里有没答复的周期会议邀请，日历里还没有这个系列，这里算不进去：
              {outlook.unresolvedInvites.join('、')}。在 Outlook 里答复（接受 / 暂定）后再点 🔄 刷新 Outlook。
            </p>
          )}

          {rows.length === 0 ? (
            <div style={{ padding: 32, textAlign: 'center', color: 'var(--tm-muted)' }}>这一周还没有可以记到 vtime 的时间。</div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: 560 }}>
                <thead>
                  <tr>
                    <th style={{ ...th, textAlign: 'left' }}>vtime 分类</th>
                    {days.map(d => (
                      <th key={d} style={{ ...th, color: d === today ? 'var(--tm-primary)' : th.color }}>
                        {weekdayLabel(d)} {d.slice(5)}
                      </th>
                    ))}
                    <th style={th}>合计</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(c => {
                    const row = summary.grid.get(c);
                    const total = days.reduce((s, d) => s + shown(row?.get(d) || 0), 0);
                    return (
                      <tr key={c}>
                        <td style={{ padding: '6px 10px', fontSize: 14, color: 'var(--tm-text)', borderBottom: '1px solid var(--tm-border)', whiteSpace: 'nowrap' }}>{c}</td>
                        {days.map(d => {
                          const minutes = row?.get(d) || 0;
                          const key = `${c}|${d}`;
                          const text = formatHours(minutes, rounding);
                          const hasFallback = (summary.items.get(key) || []).some(i => i.fallback);
                          return (
                            <td key={d} style={{ padding: 4, borderBottom: '1px solid var(--tm-border)', textAlign: 'center' }}>
                              {minutes > 0 && (
                                <button
                                  onClick={() => { setSelected(key); void copy(key, text); }}
                                  title={`${formatHm(minutes)}（精确）· 点击复制 ${text}`}
                                  style={{
                                    width: '100%',
                                    minWidth: 64,
                                    padding: '6px 4px',
                                    borderRadius: 'var(--tm-r-sm)',
                                    border: selected === key ? '2px solid var(--tm-primary)' : '1px solid transparent',
                                    background: copied === key
                                      ? 'color-mix(in srgb, var(--tm-primary) 25%, transparent)'
                                      : 'color-mix(in srgb, var(--tm-primary) 8%, transparent)',
                                    color: 'var(--tm-text)',
                                    fontFamily: 'var(--tm-font-num)',
                                    fontSize: 15,
                                    cursor: 'pointer',
                                  }}
                                >
                                  {copied === key ? '已复制' : text}
                                  {hasFallback && <span title="含未匹配规则的会议" style={{ color: 'var(--tm-danger)' }}> •</span>}
                                </button>
                              )}
                            </td>
                          );
                        })}
                        <td style={{ padding: '6px 10px', textAlign: 'center', fontFamily: 'var(--tm-font-num)', color: 'var(--tm-muted)', borderBottom: '1px solid var(--tm-border)' }}>
                          {total || ''}
                        </td>
                      </tr>
                    );
                  })}
                  <tr>
                    <td style={{ padding: '8px 10px', fontWeight: 600, color: 'var(--tm-text-2)' }}>合计</td>
                    {days.map(d => (
                      <td key={d} style={{ padding: '8px 10px', textAlign: 'center', fontWeight: 600, fontFamily: 'var(--tm-font-num)', color: 'var(--tm-text)' }}>
                        {dayTotal(d) || ''}
                      </td>
                    ))}
                    <td style={{ padding: '8px 10px', textAlign: 'center', fontWeight: 600, fontFamily: 'var(--tm-font-num)', color: 'var(--tm-text)' }}>
                      {days.reduce((s, d) => s + dayTotal(d), 0) || ''}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}

          {selected && selectedItems.length > 0 && (
            <div style={{ marginTop: 16, padding: 12, borderRadius: 'var(--tm-r-md)', background: 'var(--tm-surface-2, var(--tm-bg))' }}>
              <div style={{ fontWeight: 600, color: 'var(--tm-text)', marginBottom: 8 }}>
                {selCategory} · {weekdayLabel(selDate)} {selDate.slice(5)}
              </div>
              {selectedItems.map((item, i) => (
                <div key={i} style={{ display: 'flex', gap: 10, fontSize: 13, color: 'var(--tm-text-2)', padding: '3px 0' }}>
                  <span>{item.source === 'meeting' ? '📅' : '🍅'}</span>
                  <span style={{ fontFamily: 'var(--tm-font-num)', minWidth: 90 }}>{item.time}</span>
                  <span style={{ flex: 1 }}>
                    {item.source === 'pomodoro' && item.taskId
                      ? <a href={`#/tasks?open=${encodeURIComponent(item.taskId)}`} style={{ color: 'var(--tm-text)' }}>{item.title}</a>
                      : item.title}
                    {item.fallback && <span style={{ color: 'var(--tm-danger)' }}>（未匹配规则）</span>}
                  </span>
                  <span style={{ fontFamily: 'var(--tm-font-num)' }}>
                    {formatHm(item.minutes)}
                    {item.deducted ? <span style={{ color: 'var(--tm-muted)' }}>（重叠扣 {item.deducted} 分）</span> : null}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {summary.unassigned.length > 0 && (
          <section style={card}>
            <h3 style={{ fontSize: 16, fontWeight: 600, color: 'var(--tm-text)', margin: '0 0 6px' }}>
              🍅 没有 vtime 分类的番茄钟（{formatHm(unassignedMinutes)}，未计入上表）
            </h3>
            <p style={{ fontSize: 13, color: 'var(--tm-muted)', margin: '0 0 10px' }}>
              任务类型不是 vtime 分类（例如旧的“工作”），或没有关联任务。点任务名打开它，把类型改成 vtime 分类后会自动计入。
            </p>
            {summary.unassigned.map((u, i) => (
              <div key={i} style={{ display: 'flex', gap: 10, fontSize: 13, color: 'var(--tm-text-2)', padding: '3px 0' }}>
                <span style={{ fontFamily: 'var(--tm-font-num)', minWidth: 150 }}>{weekdayLabel(u.date)} {u.date.slice(5)} {u.time}</span>
                <span style={{ flex: 1 }}>
                  {u.taskId ? <a href={`#/tasks?open=${encodeURIComponent(u.taskId)}`} style={{ color: 'var(--tm-text)' }}>{u.title}</a> : u.title}
                  {u.type && <span style={{ color: 'var(--tm-muted)' }}>（{u.type}）</span>}
                </span>
                <span style={{ fontFamily: 'var(--tm-font-num)' }}>{formatHm(u.minutes)}</span>
              </div>
            ))}
          </section>
        )}

        {summary.meetings.length > 0 && (
          <section style={card}>
            <h3 style={{ fontSize: 16, fontWeight: 600, color: 'var(--tm-text)', margin: '0 0 6px' }}>
              📅 本周会议的分类{fallbackCount > 0 && <span style={{ color: 'var(--tm-danger)' }}>（{fallbackCount} 个未匹配规则，暂记为 04_Meetings）</span>}
            </h3>
            <p style={{ fontSize: 13, color: 'var(--tm-muted)', margin: '0 0 10px' }}>
              改了分类会记住这个会议标题，以后同名的会议都按它算。选“🚫 不计入”的会议不计时，也不占时段。
            </p>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 13 }}>
                <tbody>
                  {summary.meetings.map((m, i) => (
                    <tr
                      key={i}
                      style={{
                        background: m.match.how === 'fallback' ? 'var(--tm-danger-soft)' : undefined,
                        opacity: m.match.how === 'ignored' ? 0.55 : undefined,
                      }}
                    >
                      <td style={{ padding: '4px 8px', fontFamily: 'var(--tm-font-num)', whiteSpace: 'nowrap', color: 'var(--tm-text-2)' }}>
                        {weekdayLabel(m.date)} {m.date.slice(5)} {m.time}
                      </td>
                      <td style={{ padding: '4px 8px', color: 'var(--tm-text)' }}>
                        {m.subject}
                        {m.invite && (
                          <span
                            title="还没答复的会议邀请：日历里还没有，按收件箱里的邀请算"
                            style={{ marginLeft: 6, fontSize: 12, color: 'var(--tm-muted)', whiteSpace: 'nowrap' }}
                          >
                            📨 未答复
                          </span>
                        )}
                      </td>
                      <td style={{ padding: '4px 8px', fontFamily: 'var(--tm-font-num)', whiteSpace: 'nowrap', color: 'var(--tm-text-2)' }}>
                        {m.match.how === 'ignored' ? '不计' : formatHm(m.minutes)}
                      </td>
                      <td style={{ padding: '4px 8px' }}>
                        <select
                          value={m.match.how === 'override' ? m.match.category : m.match.how === 'ignored' ? MEETING_IGNORED : '__rule'}
                          onChange={(e) => changeMeetingCategory(m.subject, e.target.value)}
                          style={{ ...smallBtn, padding: '3px 6px', fontSize: 12 }}
                        >
                          <option value="__rule">
                            {m.match.how === 'fallback'
                              ? `默认：${m.match.category}`
                              : m.match.how === 'rule'
                                ? `按规则：${m.match.category}`
                                : '按规则（取消手动指定）'}
                          </option>
                          {taskTypes.map(c => <option key={c} value={c}>{c}</option>)}
                          <option value={MEETING_IGNORED}>🚫 不计入</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {summary.skipped.length > 0 && (
          <details style={{ ...card, padding: '12px 20px' }}>
            <summary style={{ cursor: 'pointer', fontSize: 14, color: 'var(--tm-text-2)' }}>
              未计入的日历条目（{summary.skipped.length}）
            </summary>
            {summary.skipped.map((s, i) => (
              <div key={i} style={{ display: 'flex', gap: 10, fontSize: 13, color: 'var(--tm-muted)', padding: '3px 0' }}>
                <span style={{ fontFamily: 'var(--tm-font-num)', minWidth: 150 }}>{weekdayLabel(s.date)} {s.date.slice(5)} {s.time}</span>
                <span style={{ flex: 1 }}>{s.subject}</span>
                <span>{SKIP_LABELS[s.reason]}{s.canceledByMail && '（取消邮件）'}</span>
              </div>
            ))}
          </details>
        )}
      </main>
    </div>
  );
}
