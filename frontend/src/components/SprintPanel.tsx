import React, { useEffect, useState } from 'react';
import { formatMinutes, isAiConfigured } from '../core/ai';
import { confirmDialog } from '../core/services/dialogs';
import { rewardForSprint } from '../core/figureRewards';
import {
  currentSprintNote,
  currentSprintStats,
  generateSprintNote,
  newSprintPatch,
  sprintNumber,
  upsertSprintNote,
  type SprintNote,
  type SprintTask,
} from '../core/sprint';

interface Props {
  task: SprintTask & { id: string; totalDuration?: number };
  /** 把改动写回任务（页面负责更新列表和 localStorage）。 */
  onUpdate: (patch: Pick<Partial<SprintTask>, 'sprintStartedAt' | 'sprintCount' | 'sprintNotes'>) => void;
}

const btn = (primary: boolean, disabled = false): React.CSSProperties => ({
  padding: '4px 12px',
  borderRadius: 'var(--tm-r-md)',
  border: primary ? 'none' : '1px solid var(--tm-border-strong)',
  background: primary ? (disabled ? 'var(--tm-accent-border)' : 'var(--tm-accent)') : 'var(--tm-surface)',
  color: primary ? 'var(--tm-on-color)' : 'var(--tm-text-2)',
  cursor: disabled ? 'wait' : 'pointer',
  fontSize: 13,
});

const fmt = (iso: string) => new Date(iso).toLocaleString('zh-CN', { hour12: false });

/** 任务详情里的 Sprint 计时：本轮用时、启动新 Sprint（归零）、生成 / 查看 Sprint Note。 */
const SprintPanel: React.FC<Props> = ({ task, onUpdate }) => {
  const stats = currentSprintStats(task);
  const note = currentSprintNote(task);
  const history = (task.sprintNotes ?? []).filter((n) => n !== note).sort((a, b) => (a.generatedAt < b.generatedAt ? 1 : -1));
  const [aiReady, setAiReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');
  const [openHistory, setOpenHistory] = useState(false);

  useEffect(() => {
    isAiConfigured().then(setAiReady);
  }, []);

  const startNewSprint = () => {
    const tip = note ? '' : '\n当前 Sprint 还没有生成 Sprint Note，开始新 Sprint 后就只能看到它的工作记录了。';
    if (!confirmDialog(`开始 Sprint ${sprintNumber(task) + 1}？Sprint 计时会归零，总计时继续累加。${tip}`)) return;
    rewardForSprint(task.id, task.sprintStartedAt ?? null, stats.totalMinutes);
    onUpdate(newSprintPatch(task));
  };

  const generate = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await generateSprintNote(task, aiReady);
      onUpdate({ sprintNotes: upsertSprintNote(task.sprintNotes, result) });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const copy = async (n: SprintNote) => {
    try {
      await navigator.clipboard.writeText(n.text);
      setCopied(n.id);
      setTimeout(() => setCopied(''), 1500);
    } catch {
      setError('复制失败，请手动选中文字复制。');
    }
  };

  const noteBox = (n: SprintNote) => (
    <div key={n.id} style={{ marginTop: 8 }}>
      <pre
        style={{
          margin: 0,
          padding: 10,
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
          fontFamily: 'inherit',
          fontSize: 13,
          lineHeight: 1.6,
          color: 'var(--tm-text)',
          background: 'var(--tm-surface)',
          border: '1px solid var(--tm-border)',
          borderRadius: 'var(--tm-r-sm)',
          userSelect: 'text',
        }}
      >
        {n.text}
      </pre>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4, fontSize: 12, color: 'var(--tm-faint)' }}>
        <span style={{ flex: 1 }}>
          {n.byAi ? '🤖 AI 整理' : '本地生成'}，{fmt(n.generatedAt)}
        </span>
        <button onClick={() => copy(n)} style={btn(false)}>
          {copied === n.id ? '已复制 ✓' : '📋 复制'}
        </button>
      </div>
    </div>
  );

  const outdated = note && note.notesCount < stats.sessions;

  return (
    <div
      style={{
        marginBottom: 24,
        padding: 12,
        borderRadius: 'var(--tm-r-md)',
        background: 'var(--tm-bg)',
        border: '1px solid var(--tm-border)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <strong style={{ flex: 1, fontSize: 15, color: 'var(--tm-text)' }}>🏃 Sprint {sprintNumber(task)}</strong>
        <button onClick={generate} disabled={busy} style={btn(true, busy)}>
          {busy ? '生成中…' : note ? '重新生成 Sprint Note' : '📝 生成 Sprint Note'}
        </button>
        <button onClick={startNewSprint} disabled={busy} style={btn(false)}>
          🔄 启动新 Sprint
        </button>
      </div>
      <div style={{ marginTop: 6, fontSize: 14, color: 'var(--tm-text-2)' }}>
        本 Sprint <strong>{formatMinutes(stats.totalMinutes)}</strong>，{stats.sessions} 个番茄钟
        <span style={{ color: 'var(--tm-muted)' }}>
          {' '}
          · {task.sprintStartedAt ? `${fmt(task.sprintStartedAt)} 开始` : '从任务开始计'} · 总计时{' '}
          {formatMinutes(task.totalDuration ?? 0)}
        </span>
      </div>
      {!aiReady && window.aiAPI && (
        <div style={{ marginTop: 4, fontSize: 12, color: 'var(--tm-muted)' }}>
          没有配置 AI 时，Sprint Note 会直接列出本轮的工作记录。
        </div>
      )}
      {error && <div style={{ marginTop: 8, fontSize: 13, color: 'var(--tm-danger-strong)' }}>{error}</div>}
      {note && noteBox(note)}
      {outdated && (
        <div style={{ marginTop: 4, fontSize: 12, color: 'var(--tm-warning-strong)' }}>之后又有新的番茄钟记录，可以重新生成。</div>
      )}

      {history.length > 0 && (
        <div style={{ marginTop: 10 }}>
          <button
            onClick={() => setOpenHistory(!openHistory)}
            style={{ ...btn(false), border: 'none', background: 'transparent', padding: 0, color: 'var(--tm-muted)' }}
          >
            {openHistory ? '▾' : '▸'} 以前的 Sprint Note（{history.length}）
          </button>
          {openHistory && history.map(noteBox)}
        </div>
      )}
    </div>
  );
};

export default SprintPanel;
