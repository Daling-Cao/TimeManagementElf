import React, { useState } from 'react';
import type { Figure, FigureBehavior } from '../pet/figure';
import { ActionPicker } from './figures/fields';
import { toggleId } from './figures/ui';

interface Props {
  /** 当前角色（动作列表从这里来） */
  figure: Figure;
  behavior: FigureBehavior;
  onSave: (behavior: FigureBehavior) => void;
}

const row: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  flexWrap: 'wrap',
  fontSize: '13px',
  color: 'var(--tm-text-2)',
  padding: '6px 0',
};
const input: React.CSSProperties = {
  padding: '5px 8px',
  border: '1px solid var(--tm-border-strong)',
  borderRadius: 'var(--tm-r-md)',
  backgroundColor: 'var(--tm-input-bg)',
  color: 'var(--tm-text)',
  fontSize: '13px',
};
const smallButton: React.CSSProperties = {
  padding: '4px 10px',
  borderRadius: 'var(--tm-r-md)',
  border: '1px solid var(--tm-border-strong)',
  backgroundColor: 'var(--tm-surface)',
  fontSize: '12px',
  cursor: 'pointer',
  color: 'var(--tm-text-2)',
};
const sectionTitle: React.CSSProperties = {
  fontSize: '13px',
  fontWeight: 600,
  color: 'var(--tm-text)',
  margin: '14px 0 4px',
};
const hint: React.CSSProperties = { fontSize: '12px', color: 'var(--tm-faint)' };

function toNumber(value: string, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : fallback;
}

/**
 * 编辑「什么时候播哪个动作」：每一项都可以选多个动作，播放时随机挑一个。改完点保存才写入。
 * 随机 / 时间段规则一个动作都没选时，保存后会被去掉。
 */
const PetBehaviorEditor: React.FC<Props> = ({ figure, behavior, onSave }) => {
  const [draft, setDraft] = useState<FigureBehavior>(behavior);
  const dirty = JSON.stringify(draft) !== JSON.stringify(behavior);

  const set = (patch: Partial<FigureBehavior>) => setDraft((d) => ({ ...d, ...patch }));

  const picker = (value: string[], onChange: (ids: string[]) => void, emptyLabel?: string) => (
    <ActionPicker figure={figure} value={value} emptyLabel={emptyLabel} onToggle={(id) => onChange(toggleId(value, id))} />
  );

  const firstOther = Object.keys(figure.actions).find((id) => !behavior.idle.includes(id)) ?? Object.keys(figure.actions)[0];
  const starter = firstOther ? [firstOther] : [];

  return (
    <div>
      <div style={sectionTitle}>基本</div>
      <div style={row}>
        <span style={{ width: '120px' }}>闲置时</span>
        {picker(draft.idle, (idle) => set({ idle }), '没选时用第一个动作')}
      </div>
      <div style={row}>
        <span style={{ width: '120px' }}>番茄钟进行中</span>
        {picker(draft.focus, (focus) => set({ focus }), '没选时和闲置一样')}
      </div>
      <div style={row}>
        <span style={{ width: '120px' }}>番茄钟暂停时</span>
        {picker(draft.paused, (paused) => set({ paused }), '没选时和进行中一样')}
      </div>
      <div style={row}>
        <span style={{ width: '120px' }}>休息时</span>
        {picker(draft.break, (value) => set({ break: value }), '没选时和闲置一样')}
      </div>
      <div style={row}>
        <span style={{ width: '120px' }}>完成一个番茄后</span>
        {picker(draft.celebrate.actions, (actions) => set({ celebrate: { ...draft.celebrate, actions } }), '没选时用闲置动作')}
        播放
        <input
          type="number"
          min={1}
          max={60}
          value={draft.celebrate.seconds}
          onChange={(e) =>
            set({
              celebrate: { ...draft.celebrate, seconds: toNumber(e.target.value, 6) },
            })
          }
          style={{ ...input, width: '64px' }}
        />
        秒
      </div>

      <div style={sectionTitle}>闲置时随机出现</div>
      <div style={hint}>不在专注、休息时，每隔一段随机时间播放一次，播完回到闲置。</div>
      {draft.random.map((rule, i) => (
        <div key={i} style={row}>
          {picker(rule.actions, (actions) =>
            set({ random: draft.random.map((r, j) => (j === i ? { ...r, actions } : r)) }),
            '一个都没选时保存后会去掉这条',
          )}
          每隔
          <input
            type="number"
            min={1}
            max={1440}
            value={rule.minMinutes}
            onChange={(e) =>
              set({
                random: draft.random.map((r, j) =>
                  j === i ? { ...r, minMinutes: toNumber(e.target.value, 30) } : r,
                ),
              })
            }
            style={{ ...input, width: '64px' }}
          />
          –
          <input
            type="number"
            min={1}
            max={1440}
            value={rule.maxMinutes}
            onChange={(e) =>
              set({
                random: draft.random.map((r, j) =>
                  j === i ? { ...r, maxMinutes: toNumber(e.target.value, 45) } : r,
                ),
              })
            }
            style={{ ...input, width: '64px' }}
          />
          分钟，持续
          <input
            type="number"
            min={1}
            max={60}
            value={rule.seconds}
            onChange={(e) =>
              set({
                random: draft.random.map((r, j) =>
                  j === i ? { ...r, seconds: toNumber(e.target.value, 6) } : r,
                ),
              })
            }
            style={{ ...input, width: '64px' }}
          />
          秒
          <button
            style={smallButton}
            onClick={() => set({ random: draft.random.filter((_, j) => j !== i) })}
          >
            删除
          </button>
        </div>
      ))}
      {draft.random.length < 10 && (
        <button
          style={{ ...smallButton, marginTop: '4px' }}
          onClick={() =>
            set({
              random: [
                ...draft.random,
                { actions: starter, minMinutes: 30, maxMinutes: 45, seconds: 6 },
              ],
            })
          }
        >
          ＋ 添加随机动作
        </button>
      )}

      <div style={sectionTitle}>按时间段替换闲置动作</div>
      <div style={hint}>例如 22:00–07:00 显示「睡觉」。结束时间早于开始时间表示跨过午夜；多条重叠时用靠上的那条。</div>
      {draft.schedule.map((rule, i) => (
        <div key={i} style={row}>
          <input
            type="time"
            value={rule.from}
            onChange={(e) =>
              set({
                schedule: draft.schedule.map((r, j) =>
                  j === i ? { ...r, from: e.target.value || r.from } : r,
                ),
              })
            }
            style={input}
          />
          到
          <input
            type="time"
            value={rule.to}
            onChange={(e) =>
              set({
                schedule: draft.schedule.map((r, j) =>
                  j === i ? { ...r, to: e.target.value || r.to } : r,
                ),
              })
            }
            style={input}
          />
          显示
          {picker(rule.actions, (actions) =>
            set({ schedule: draft.schedule.map((r, j) => (j === i ? { ...r, actions } : r)) }),
            '一个都没选时保存后会去掉这条',
          )}
          <button
            style={smallButton}
            onClick={() => set({ schedule: draft.schedule.filter((_, j) => j !== i) })}
          >
            删除
          </button>
        </div>
      ))}
      {draft.schedule.length < 10 && (
        <button
          style={{ ...smallButton, marginTop: '4px' }}
          onClick={() =>
            set({
              schedule: [...draft.schedule, { from: '22:00', to: '07:00', actions: [...draft.idle] }],
            })
          }
        >
          ＋ 添加时间段
        </button>
      )}

      <div style={{ display: 'flex', gap: '8px', marginTop: '16px', alignItems: 'center' }}>
        <button
          disabled={!dirty}
          onClick={() => onSave(draft)}
          style={{
            padding: '6px 14px',
            borderRadius: 'var(--tm-r-md)',
            border: 'none',
            fontSize: '13px',
            cursor: dirty ? 'pointer' : 'default',
            backgroundColor: dirty ? 'var(--tm-primary)' : 'var(--tm-border)',
            color: dirty ? 'var(--tm-on-color)' : 'var(--tm-faint)',
          }}
        >
          保存行为设置
        </button>
        {dirty && (
          <button style={smallButton} onClick={() => setDraft(behavior)}>
            撤销修改
          </button>
        )}
        {dirty && <span style={{ fontSize: '12px', color: 'var(--tm-warning)' }}>有未保存的修改</span>}
      </div>
    </div>
  );
};

export default PetBehaviorEditor;
