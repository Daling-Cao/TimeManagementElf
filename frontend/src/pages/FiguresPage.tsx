// 角色设置页 #/figures：整个编辑区由 figure.json（角色内容）和 electron/figure-slots.json（情境列表）生成。
// 所有改动都交给主进程（window.figuresAPI）清洗后写回 figure.json；页面自己从不写文件。
import React, { useCallback, useEffect, useRef, useState } from 'react';
import PetBehaviorEditor from '../components/PetBehaviorEditor';
import ActionsEditor from '../components/figures/ActionsEditor';
import FigureInfoEditor, { TextsEditor } from '../components/figures/FigureInfoEditor';
import FoodsEditor from '../components/figures/FoodsEditor';
import SlotsEditor from '../components/figures/SlotsEditor';
import type { EditorProps, FigureCall, FigureEdit } from '../components/figures/ui';
import { button, card, hint } from '../components/figures/ui';
import { confirmDialog } from '../core/services/dialogs';
import type { FigureInfo } from '../pet/figure';
import type { FigureResult } from '../pet/petAPI';

const FALLBACK_ID = 'xiaobai';
const SCALES = [0.3, 0.4, 0.5, 0.75, 1, 1.5];

type Message = { text: string; error?: boolean };

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

const Section: React.FC<{ title: string; readOnly?: boolean; children: React.ReactNode }> = ({ title, readOnly, children }) => (
  <section style={{ ...card, padding: '14px 16px', marginBottom: '16px' }}>
    <h2 style={{ fontSize: '16px', color: 'var(--tm-text)', margin: '0 0 12px' }}>{title}</h2>
    {/* fieldset disabled：内置角色的所有输入一次性变成只读 */}
    <fieldset disabled={readOnly} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      {children}
    </fieldset>
  </section>
);

const FiguresPage: React.FC = () => {
  const api = window.figuresAPI;
  const [figures, setFigures] = useState<FigureInfo[]>([]);
  const [editingId, setEditingId] = useState('');
  const [activeId, setActiveId] = useState('');
  const [message, setMessage] = useState<Message | null>(null);
  const [pending, setPending] = useState(0);
  const [scale, setScale] = useState(0.5);
  useEffect(() => {
    void api?.getScale().then(setScale);
  }, [api]);

  // 排队提交：每个修改都在上一个完成后、基于最新的角色内容计算
  const figuresRef = useRef<FigureInfo[]>([]);
  const queue = useRef<Promise<void>>(Promise.resolve());

  const putFigures = useCallback((list: FigureInfo[]) => {
    figuresRef.current = list;
    setFigures(list);
  }, []);

  const putOne = useCallback(
    (info: FigureInfo) => {
      const cur = figuresRef.current;
      putFigures(cur.some((f) => f.id === info.id) ? cur.map((f) => (f.id === info.id ? info : f)) : [...cur, info]);
    },
    [putFigures],
  );

  const refresh = useCallback(async () => {
    if (!api) return;
    try {
      const [list, selected] = await Promise.all([api.list(), api.getSelected()]);
      putFigures(list);
      setActiveId(selected || FALLBACK_ID);
      setEditingId((cur) => (list.some((f) => f.id === cur) ? cur : selected || list[0]?.id || ''));
    } catch (error) {
      setMessage({ text: `读取角色列表失败：${errorText(error)}`, error: true });
    }
  }, [api, putFigures]);

  useEffect(() => {
    refresh();
  }, [refresh]);
  // 角色列表或内容变了（包括别处改的、收件文件夹装的、手改 figure.json）
  useEffect(() => api?.onChanged(() => void refresh()), [api, refresh]);
  // 右键菜单切换角色、删除后回退…
  useEffect(() => api?.onSelectedChanged((id) => setActiveId(id || FALLBACK_ID)), [api]);

  const enqueue = useCallback((job: () => Promise<void>) => {
    setPending((n) => n + 1);
    queue.current = queue.current
      .then(job)
      .catch((error) => setMessage({ text: errorText(error), error: true }))
      .finally(() => setPending((n) => n - 1));
  }, []);

  /** 统一处理 FigureResult：成功就更新列表里的这一项，失败显示错误。 */
  const settle = useCallback(
    (res: FigureResult<FigureInfo>, ok?: string) => {
      if (!res.ok) {
        setMessage({ text: res.error, error: true });
        return;
      }
      putOne(res.result);
      if (ok) setMessage({ text: ok });
    },
    [putOne],
  );

  if (!api) {
    return (
      <div style={{ minHeight: '100vh', backgroundColor: 'var(--tm-bg)', padding: '48px 16px', textAlign: 'center', color: 'var(--tm-muted)' }}>
        <div style={{ fontSize: '40px', marginBottom: '12px' }}>🎨</div>
        <p>编辑角色只在桌面版可用。</p>
        <a href="#/tasks" style={{ color: 'var(--tm-primary)' }}>
          ← 返回任务
        </a>
      </div>
    );
  }

  const editing = figures.find((f) => f.id === editingId) ?? null;

  const edit: FigureEdit = (mutate, ok) => {
    const id = editingId;
    enqueue(async () => {
      const cur = figuresRef.current.find((f) => f.id === id);
      if (!cur || cur.builtin) return;
      const patch = mutate(cur.figure);
      if (!Object.keys(patch).length) return;
      settle(await api.update(id, patch), ok);
    });
  };

  const call: FigureCall = (task, ok) => enqueue(async () => settle(await task(), ok));

  const copyFigure = (from: FigureInfo) =>
    enqueue(async () => {
      const name = from.builtin ? `我的${from.name}` : `${from.name}（副本）`;
      const res = await api.create({ copyFrom: from.id, name: name.slice(0, 40) });
      settle(res, `已复制成「${res.ok ? res.result.name : name}」，现在可以修改了`);
      if (res.ok) setEditingId(res.result.id);
    });

  const importZip = () =>
    enqueue(async () => {
      const info = await api.importZip();
      if (!info) return; // 取消，或者失败（主进程已提示）
      putOne(info);
      setEditingId(info.id);
      setMessage({ text: `已安装角色「${info.name}」${info.version}` });
    });

  const exportZip = (info: FigureInfo) =>
    enqueue(async () => {
      const saved = await api.exportZip(info.id);
      if (saved) setMessage({ text: `已导出到 ${saved}` });
    });

  const removeFigure = (info: FigureInfo) => {
    if (!confirmDialog(`删除角色「${info.name}」？\n\n角色文件夹会移到备份（figures/.backup），食物库存会保留。`)) return;
    enqueue(async () => {
      const res = await api.remove(info.id);
      if (!res.ok) {
        setMessage({ text: res.error, error: true });
        return;
      }
      setMessage({ text: `角色「${info.name}」已删除` });
      await refresh();
    });
  };

  const activate = (id: string) => {
    api.select(id);
    setActiveId(id);
    setMessage({ text: '桌面角色已换好' });
  };

  const fail = (text: string) => setMessage({ text, error: true });

  const listItem = (f: FigureInfo) => (
    <div
      key={f.id}
      onClick={() => setEditingId(f.id)}
      style={{
        padding: '8px 10px',
        borderRadius: 'var(--tm-r-md)',
        cursor: 'pointer',
        backgroundColor: f.id === editingId ? 'var(--tm-primary-soft)' : 'transparent',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <span style={{ flex: 1, fontSize: '14px', color: 'var(--tm-text)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {f.name}
        </span>
        {f.id === activeId && <span style={{ fontSize: '11px', color: 'var(--tm-success)', fontWeight: 600 }}>使用中</span>}
        <span style={{ fontSize: '11px', color: 'var(--tm-faint)' }}>{f.builtin ? '内置 · 只读' : f.version}</span>
      </div>
      {f.builtin && (
        <button
          type="button"
          style={{ ...button(), padding: '3px 8px', fontSize: '12px', marginTop: '6px' }}
          onClick={(e) => {
            e.stopPropagation();
            copyFigure(f);
          }}
        >
          复制一份来改
        </button>
      )}
    </div>
  );

  const builtins = figures.filter((f) => f.builtin);
  const users = figures.filter((f) => !f.builtin);
  const props: EditorProps | null = editing ? { info: editing, active: editing.id === activeId, edit, call, fail } : null;

  return (
    <div style={{ minHeight: '100vh', backgroundColor: 'var(--tm-bg)' }}>
      <header style={{ backgroundColor: 'var(--tm-surface)', borderBottom: '1px solid var(--tm-border)' }}>
        <div
          style={{
            maxWidth: '76rem',
            margin: '0 auto',
            padding: '0 16px',
            height: '64px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <h1 style={{ fontSize: '24px', fontWeight: 'bold', color: 'var(--tm-primary)', margin: 0 }}>🎨 角色</h1>
          <span style={{ flex: 1, fontSize: '12px', color: 'var(--tm-muted)' }}>{pending > 0 ? '保存中…' : ''}</span>
          <label style={{ fontSize: '14px', color: 'var(--tm-text)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            桌面大小
            <select
              value={scale}
              onChange={(e) => {
                const v = Number(e.target.value);
                setScale(v);
                api.setScale(v);
              }}
            >
              {SCALES.map((v) => (
                <option key={v} value={v}>
                  {Math.round(v * 100)}%{v === 0.5 ? '（默认）' : ''}
                </option>
              ))}
            </select>
          </label>
          <a href="#/tasks" style={{ color: 'var(--tm-primary)', fontSize: '14px' }}>
            ← 返回任务
          </a>
        </div>
      </header>

      <main
        style={{
          maxWidth: '76rem',
          margin: '0 auto',
          padding: '24px 16px',
          display: 'flex',
          flexWrap: 'wrap',
          gap: '20px',
          alignItems: 'flex-start',
        }}
      >
        <aside style={{ ...card, padding: '12px', flex: '1 1 240px', maxWidth: '300px', boxSizing: 'border-box' }}>
          <div style={{ fontSize: '12px', color: 'var(--tm-muted)', margin: '4px 4px 8px' }}>内置角色</div>
          {builtins.map(listItem)}
          <div style={{ fontSize: '12px', color: 'var(--tm-muted)', margin: '12px 4px 8px' }}>我的角色</div>
          {users.length === 0 && (
            <div style={{ ...hint, padding: '4px 10px 8px' }}>还没有。点「复制一份来改」或导入一个角色包。</div>
          )}
          {users.map(listItem)}
          <div
            style={{
              borderTop: '1px solid var(--tm-surface-alt)',
              marginTop: '12px',
              paddingTop: '12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
            }}
          >
            {builtins[0] && (
              <button type="button" style={button('primary')} onClick={() => copyFigure(builtins.find((f) => f.id === FALLBACK_ID) ?? builtins[0])}>
                ＋ 新建（从内置猫复制）
              </button>
            )}
            <button type="button" style={button()} onClick={importZip}>
              📦 导入角色包…
            </button>
            <button type="button" style={button()} onClick={() => api.openFolder()}>
              📂 打开角色文件夹
            </button>
          </div>
        </aside>

        <div style={{ flex: '999 1 480px', minWidth: 0 }}>
          {message && (
            <div
              role={message.error ? 'alert' : 'status'}
              style={{
                ...card,
                padding: '10px 14px',
                marginBottom: '16px',
                fontSize: '13px',
                display: 'flex',
                gap: '8px',
                alignItems: 'center',
                color: message.error ? 'var(--tm-danger-strong)' : 'var(--tm-success-strong)',
                backgroundColor: message.error ? 'var(--tm-danger-soft)' : 'var(--tm-success-soft)',
                borderColor: message.error ? 'var(--tm-danger-border)' : 'var(--tm-success-border)',
                whiteSpace: 'pre-wrap',
              }}
            >
              <span style={{ flex: 1 }}>{message.text}</span>
              <button
                type="button"
                aria-label="关闭提示"
                onClick={() => setMessage(null)}
                style={{ border: 0, background: 'transparent', cursor: 'pointer', color: 'inherit', fontSize: '14px' }}
              >
                ✕
              </button>
            </div>
          )}

          {!editing || !props ? (
            <div style={{ ...card, padding: '32px', color: 'var(--tm-muted)', fontSize: '14px' }}>在左边选一个角色。</div>
          ) : (
            <>
              <div style={{ ...card, padding: '14px 16px', marginBottom: '16px', display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
                <div style={{ flex: 1, minWidth: '160px' }}>
                  <div style={{ fontSize: '18px', fontWeight: 600, color: 'var(--tm-text)' }}>{editing.name}</div>
                  <div style={hint}>
                    {editing.id} · {editing.version}
                    {editing.figure.author ? ` · ${editing.figure.author}` : ''}
                  </div>
                </div>
                {editing.id === activeId ? (
                  <span style={{ fontSize: '13px', color: 'var(--tm-success)', fontWeight: 600 }}>✔ 桌面上正在使用</span>
                ) : (
                  <button type="button" style={button('primary')} onClick={() => activate(editing.id)}>
                    设为桌面角色
                  </button>
                )}
              </div>

              {editing.builtin && (
                <div
                  style={{
                    ...card,
                    padding: '12px 16px',
                    marginBottom: '16px',
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '10px',
                    alignItems: 'center',
                    backgroundColor: 'var(--tm-warning-soft)',
                    borderColor: 'var(--tm-warning-border)',
                    color: 'var(--tm-warning-strong)',
                    fontSize: '13px',
                  }}
                >
                  <span style={{ flex: 1, minWidth: '200px' }}>
                    <b>内置角色是只读的</b>。想改它的动作、食物或文字，先复制一份，改的是你自己的那份。
                  </span>
                  <button type="button" style={button('primary')} onClick={() => copyFigure(editing)}>
                    复制一份来改
                  </button>
                </div>
              )}

              <Section title="基本信息" readOnly={editing.builtin}>
                <FigureInfoEditor {...props} />
              </Section>
              <Section title="动作" readOnly={editing.builtin}>
                <ActionsEditor {...props} />
              </Section>
              <Section title="情境" readOnly={editing.builtin}>
                <SlotsEditor {...props} />
              </Section>
              <Section title="行为" readOnly={editing.builtin}>
                <PetBehaviorEditor
                  key={`${editing.id}:${JSON.stringify(editing.figure.behavior)}`}
                  figure={editing.figure}
                  behavior={editing.figure.behavior}
                  onSave={(behavior) => edit(() => ({ behavior }), '行为设置已保存')}
                />
              </Section>
              <Section title="食物" readOnly={editing.builtin}>
                <FoodsEditor {...props} />
              </Section>
              <Section title="文字" readOnly={editing.builtin}>
                <TextsEditor {...props} />
              </Section>
              <Section title="导出 · 打开文件夹 · 删除">
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                  <button type="button" style={button()} onClick={() => exportZip(editing)}>
                    📦 导出角色包…
                  </button>
                  <button type="button" style={button()} onClick={() => api.openFolder(editing.id)}>
                    📂 打开文件夹
                  </button>
                  {!editing.builtin && (
                    <button type="button" style={button('danger')} onClick={() => removeFigure(editing)}>
                      删除角色
                    </button>
                  )}
                </div>
                <p style={{ ...hint, margin: '10px 0 0' }}>
                  导出的 zip 可以发给别人，对方用「📦 导入角色包…」或放进角色文件夹的 inbox 里就能装上。
                  也可以在文件夹里直接改 figure.json，保存后会自动重新加载；改错时继续用上一份有效的配置。
                </p>
              </Section>
            </>
          )}
        </div>
      </main>
    </div>
  );
};

export default FiguresPage;
