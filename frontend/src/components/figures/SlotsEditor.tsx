// 角色设置页「情境」：按 electron/figure-slots.json 分组，每个情境多选动作，显示回退提示。
import React from 'react';
import slotsData from '../../../electron/figure-slots.json';
import type { SlotRegistry } from '../../pet/figure';
import { PreviewButton } from './ActionsEditor';
import { ActionPicker } from './fields';
import type { EditorProps } from './ui';
import { card, hint, toggleId } from './ui';

const registry = slotsData as SlotRegistry;
const slotName = (id: string) => registry.slots.find((s) => s.id === id)?.name ?? id;

const SlotsEditor: React.FC<EditorProps> = ({ info, active, edit }) => {
  const fig = info.figure;
  return (
    <div>
      <p style={{ ...hint, margin: '0 0 12px' }}>
        情境是程序里角色会遇到的场合（走路、跳、被拖着…）。每个情境可以选几个动作，播放时随机挑一个；
        没选时按提示里的顺序借用别的情境，都没有就用闲置动作加上默认的晃动效果。
        多段动作会依次连播，比如「走着走着忽然跳起来」= 走路 → 起跳 → 空中 → 落地 → 走路。
      </p>
      {registry.groups.map((group) => (
        <div key={group.id} style={{ marginBottom: '14px' }}>
          <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--tm-text)', margin: '8px 0' }}>{group.name}</div>
          <div style={{ display: 'grid', gap: '8px' }}>
            {registry.slots
              .filter((s) => s.group === group.id)
              .map((slot) => {
                const chosen = Object.hasOwn(fig.slots, slot.id) ? fig.slots[slot.id] : [];
                // 提示文字里已经说了没填时怎么办；这里只补上回退链
                const fallback = slot.fallback.length ? `没选时用：${slot.fallback.map(slotName).join(' → ')}` : undefined;
                return (
                  <div key={slot.id} style={{ ...card, boxShadow: 'none', padding: '10px 12px' }}>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'baseline', flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 600, fontSize: '13px', color: 'var(--tm-text)' }}>{slot.name}</span>
                      <span style={hint}>{slot.hint}</span>
                      <span style={{ flex: 1 }} />
                      <PreviewButton active={active} target={slot.id} />
                    </div>
                    <div style={{ marginTop: '6px' }}>
                      <ActionPicker
                        figure={fig}
                        value={chosen}
                        emptyLabel={fallback}
                        onToggle={(id) => edit((f) => ({ slots: { ...f.slots, [slot.id]: toggleId(f.slots[slot.id], id) } }))}
                      />
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      ))}
    </div>
  );
};

export default SlotsEditor;
