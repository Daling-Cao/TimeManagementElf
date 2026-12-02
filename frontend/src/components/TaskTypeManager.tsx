import { useMemo, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { confirmDialog } from '../core/services/dialogs';
import { renameMeetingOverrideCategory } from '../core/vtime';
import { DEFAULT_TASK_TYPES, resetTaskTypes, setTaskTypes, useTaskTypes } from '../core/taskTypes';

interface Props {
  /** 当前所有任务的类型，用来显示“几个任务在用”。 */
  taskTypesInUse: readonly (string | undefined)[];
  /** 改名时把用旧名字的任务一起改掉（由任务列表页更新 tasks）。 */
  onRename: (from: string, to: string) => void;
  onClose: () => void;
}

const input: CSSProperties = {
  flex: 1,
  minWidth: 0,
  padding: '8px 10px',
  border: '1px solid var(--tm-border-strong)',
  borderRadius: 'var(--tm-r-md)',
  fontSize: 14,
  boxSizing: 'border-box',
};

const btn: CSSProperties = {
  padding: '8px 14px',
  border: '1px solid var(--tm-border-strong)',
  borderRadius: 'var(--tm-r-md)',
  background: 'var(--tm-surface)',
  color: 'var(--tm-text)',
  fontSize: 13,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};

const primaryBtn: CSSProperties = { ...btn, background: 'var(--tm-primary)', color: 'var(--tm-on-color)', border: 'none' };
const dangerBtn: CSSProperties = { ...btn, background: 'var(--tm-danger)', color: 'var(--tm-on-color)', border: 'none' };
const iconBtn: CSSProperties = { ...btn, padding: '4px 8px', fontSize: 12 };

/**
 * 任务类型管理：增加、改名、单个删除、批量删除、恢复默认。
 * 删掉的类型不会改动已有任务——它们在下拉框里显示为“（旧类型）”。
 */
export default function TaskTypeManager({ taskTypesInUse, onRename, onClose }: Props) {
  const types = useTaskTypes();
  const [newName, setNewName] = useState('');
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);
  const [editName, setEditName] = useState('');

  const usage = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of taskTypesInUse) if (t) m.set(t, (m.get(t) || 0) + 1);
    return m;
  }, [taskTypesInUse]);

  // 列表变了（别处删掉 / 改名）时，选中项里只保留还存在的
  const selectedNow = [...selected].filter(t => types.includes(t));
  const allSelected = types.length > 0 && selectedNow.length === types.length;

  const usedNote = (names: string[]) => {
    const n = names.reduce((sum, t) => sum + (usage.get(t) || 0), 0);
    return n > 0 ? `\n\n有 ${n} 个任务在用这些类型，它们会保留原类型（显示为“旧类型”）。` : '';
  };

  const add = () => {
    const name = newName.trim();
    if (!name) return setError('请输入类型名称');
    if (name === 'custom') return setError('这个名字是保留字，请换一个');
    if (types.includes(name)) return setError(`「${name}」已经存在`);
    setTaskTypes([...types, name]);
    setNewName('');
    setError('');
  };

  const remove = (name: string) => {
    if (!confirmDialog(`确定删除任务类型「${name}」吗？${usedNote([name])}`)) return;
    setTaskTypes(types.filter(t => t !== name));
    setSelected(prev => {
      const next = new Set(prev);
      next.delete(name);
      return next;
    });
  };

  const removeSelected = () => {
    if (selectedNow.length === 0) return;
    if (!confirmDialog(`确定删除选中的 ${selectedNow.length} 个任务类型吗？\n\n${selectedNow.join('\n')}${usedNote(selectedNow)}`)) return;
    const drop = new Set(selectedNow);
    setTaskTypes(types.filter(t => !drop.has(t)));
    setSelected(new Set());
  };

  const toggle = (name: string) =>
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  const startEdit = (name: string) => {
    setEditing(name);
    setEditName(name);
    setError('');
  };

  const saveEdit = () => {
    if (editing === null) return;
    const to = editName.trim();
    if (!to || to === editing) return setEditing(null);
    if (to === 'custom') return setError('这个名字是保留字，请换一个');
    if (types.includes(to)) return setError(`「${to}」已经存在`);
    const used = usage.get(editing) || 0;
    if (used > 0 && !confirmDialog(`把「${editing}」改名为「${to}」？\n\n用这个类型的 ${used} 个任务也会一起改成「${to}」。`)) return;
    setTaskTypes(types.map(t => (t === editing ? to : t)));
    if (used > 0) onRename(editing, to);
    renameMeetingOverrideCategory(editing, to);
    setSelected(prev => {
      if (!prev.has(editing)) return prev;
      const next = new Set(prev);
      next.delete(editing);
      next.add(to);
      return next;
    });
    setEditing(null);
    setError('');
  };

  const restoreDefaults = () => {
    if (!confirmDialog(`恢复为默认的 ${DEFAULT_TASK_TYPES.length} 个 vtime 分类？\n\n你自己加的类型会被移除（已有任务不受影响）。`)) return;
    resetTaskTypes();
    setSelected(new Set());
    setEditing(null);
  };

  const enterKey = (fn: () => void) => (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.key === 'Process') return;
    if (e.key === 'Enter') fn();
    if (e.key === 'Escape') {
      e.stopPropagation();
      setEditing(null);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'var(--tm-overlay)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 2000,
      }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="任务类型管理"
        style={{
          backgroundColor: 'var(--tm-surface)',
          borderRadius: 'var(--tm-r-lg)',
          padding: 24,
          width: '90%',
          maxWidth: 560,
          maxHeight: '85vh',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: 'var(--tm-shadow-lg)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
          <h3 style={{ fontSize: 20, fontWeight: 600, color: 'var(--tm-text)', margin: 0 }}>🏷️ 任务类型管理</h3>
          <button onClick={onClose} style={iconBtn} aria-label="关闭">✕</button>
        </div>

        {/* 增加 */}
        <div style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
          <input
            value={newName}
            onChange={(e) => { setNewName(e.target.value); setError(''); }}
            onKeyDown={enterKey(add)}
            placeholder="新类型名称，例如 vtime 里的分类名"
            style={input}
            autoFocus
          />
          <button onClick={add} style={primaryBtn}>+ 增加</button>
        </div>
        <div style={{ minHeight: 18, fontSize: 12, color: 'var(--tm-danger)', marginBottom: 8 }}>{error}</div>

        {/* 批量操作 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 4px', borderBottom: '1px solid var(--tm-border)' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--tm-text-2)', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={allSelected}
              onChange={() => setSelected(allSelected ? new Set() : new Set(types))}
              disabled={types.length === 0}
            />
            全选（{types.length}）
          </label>
          <div style={{ flex: 1 }} />
          <button
            onClick={removeSelected}
            disabled={selectedNow.length === 0}
            style={{ ...dangerBtn, opacity: selectedNow.length === 0 ? 0.45 : 1, cursor: selectedNow.length === 0 ? 'default' : 'pointer' }}
          >
            🗑 删除选中{selectedNow.length > 0 ? `（${selectedNow.length}）` : ''}
          </button>
        </div>

        {/* 列表 */}
        <div style={{ overflowY: 'auto', flex: 1, minHeight: 120 }}>
          {types.length === 0 && (
            <div style={{ textAlign: 'center', padding: 32, color: 'var(--tm-muted)', fontSize: 14 }}>
              还没有任务类型。新建任务时仍可以用“自定义...”。
            </div>
          )}
          {types.map((t) => {
            const used = usage.get(t) || 0;
            const isEditing = editing === t;
            return (
              <div
                key={t}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '8px 4px',
                  borderBottom: '1px solid var(--tm-border)',
                  background: selected.has(t) ? 'color-mix(in srgb, var(--tm-primary) 8%, transparent)' : undefined,
                }}
              >
                <input type="checkbox" checked={selected.has(t)} onChange={() => toggle(t)} aria-label={`选择 ${t}`} />
                {isEditing ? (
                  <>
                    <input
                      value={editName}
                      onChange={(e) => { setEditName(e.target.value); setError(''); }}
                      onKeyDown={enterKey(saveEdit)}
                      style={{ ...input, padding: '4px 8px' }}
                      autoFocus
                    />
                    <button onClick={saveEdit} style={iconBtn}>保存</button>
                    <button onClick={() => { setEditing(null); setError(''); }} style={iconBtn}>取消</button>
                  </>
                ) : (
                  <>
                    <span
                      style={{ flex: 1, minWidth: 0, fontSize: 14, color: 'var(--tm-text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                      title={t}
                      onDoubleClick={() => startEdit(t)}
                    >
                      {t}
                    </span>
                    {used > 0 && (
                      <span style={{ fontSize: 12, color: 'var(--tm-muted)', whiteSpace: 'nowrap' }}>{used} 个任务</span>
                    )}
                    <button onClick={() => startEdit(t)} style={iconBtn} title="改名">✏️</button>
                    <button onClick={() => remove(t)} style={iconBtn} title="删除">🗑</button>
                  </>
                )}
              </div>
            );
          })}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 16, gap: 12 }}>
          <button onClick={restoreDefaults} style={{ ...btn, color: 'var(--tm-muted)' }}>恢复默认</button>
          <span style={{ fontSize: 12, color: 'var(--tm-muted)', flex: 1, textAlign: 'right' }}>
            删除类型不会改动已有任务
          </span>
          <button onClick={onClose} style={primaryBtn}>完成</button>
        </div>
      </div>
    </div>
  );
}
