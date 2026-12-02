// 角色设置页「动作」：添加、重命名、删除动作；每个动作上传朝左 / 朝右文件、单独大小、CSS 动效、预览。
import React, { useState } from 'react';
import slotsData from '../../../electron/figure-slots.json';
import { confirmDialog } from '../../core/services/dialogs';
import type { FigureAction, Motion, SlotRegistry } from '../../pet/figure';
import { MOTION_LABELS, actionRefs, actionSource, newItemId } from '../../pet/figure';
import { SizeSlider, TextField, UploadButton } from './fields';
import type { EditorProps } from './ui';
import { button, card, checkerboard, fieldInput, hint, label, readImageFile, smallButton } from './ui';

const registry = slotsData as SlotRegistry;

/** 一侧（朝左 / 朝右）的预览格：自己的文件，或另一侧镜像过来的。 */
const SideCell: React.FC<
  EditorProps & { actionId: string; action: FigureAction; side: 'l' | 'r' }
> = ({ info, actionId, action, side, call, fail }) => {
  const [dragOver, setDragOver] = useState(false);
  const own = action.files[side];
  const src = actionSource(info, actionId, side === 'r');
  const title = side === 'l' ? '⬅️ 朝左' : '➡️ 朝右';
  const upload = async (file: File) => {
    try {
      const { data, ext } = await readImageFile(file);
      call(() => window.figuresAPI!.setActionFile(info.id, actionId, side, data, ext), `「${action.name}」${title}已更新`);
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error));
    }
  };
  return (
    <div
      style={{ flex: 1, minWidth: '130px', borderRadius: 'var(--tm-r-md)', outline: dragOver ? '2px dashed var(--tm-primary)' : 'none' }}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const file = e.dataTransfer.files[0];
        if (file && !info.builtin) upload(file);
      }}
    >
      <div style={{ fontSize: '12px', color: 'var(--tm-muted)', marginBottom: '4px' }}>
        {title}
        {!own && src && '（镜像另一侧）'}
      </div>
      <div
        style={{
          ...checkerboard,
          height: '96px',
          borderRadius: 'var(--tm-r-md)',
          border: own ? '1px solid var(--tm-border)' : '1px dashed var(--tm-border-strong)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        }}
      >
        {src ? (
          <img
            key={src.url}
            src={src.url}
            alt={`${action.name} ${title}`}
            draggable={false}
            style={{
              width: '88px',
              height: '88px',
              objectFit: 'contain',
              transform: src.mirrored ? 'scaleX(-1)' : undefined,
              opacity: src.mirrored ? 0.75 : 1,
              imageRendering: info.figure.pixelated ? 'pixelated' : 'auto',
            }}
          />
        ) : (
          <span style={hint}>拖图片到这里或点「上传」</span>
        )}
      </div>
      <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '6px' }}>
        <UploadButton text={own ? '替换' : '上传'} style={smallButton} onFile={upload} />
        {own && (
          <button
            type="button"
            style={smallButton}
            onClick={() => call(() => window.figuresAPI!.clearActionFile(info.id, actionId, side), `已移除${title}的文件`)}
          >
            移除
          </button>
        )}
      </div>
    </div>
  );
};

const ActionCard: React.FC<EditorProps & { actionId: string }> = (props) => {
  const { info, active, actionId, edit } = props;
  const fig = info.figure;
  const action = fig.actions[actionId];

  const remove = () => {
    const refs = actionRefs(fig, actionId, registry);
    const where = refs.length ? `\n\n这些地方在用它，会一起移除：\n· ${refs.join('\n· ')}` : '';
    if (!confirmDialog(`删除动作「${action.name}」？${where}`)) return;
    edit((f) => {
      const actions = { ...f.actions };
      delete actions[actionId];
      return { actions };
    }, `动作「${action.name}」已删除`);
  };

  const patchAction = (patch: Partial<FigureAction>, ok?: string) =>
    edit((f) => (f.actions[actionId] ? { actions: { ...f.actions, [actionId]: { ...f.actions[actionId], ...patch } } } : {}), ok);

  return (
    <div style={{ ...card, padding: '12px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px' }}>
        <TextField
          value={action.name}
          maxLength={20}
          width="100%"
          onCommit={(name) => patchAction({ name }, '动作名字已保存')}
        />
        <code style={{ fontSize: '11px', color: 'var(--tm-faint)' }} title="动作 id（figure.json 里引用它）">
          {actionId}
        </code>
        <button type="button" style={{ ...smallButton, ...button('danger'), padding: '3px 8px', fontSize: '12px' }} onClick={remove}>
          删除
        </button>
      </div>
      <div style={{ display: 'flex', gap: '10px' }}>
        <SideCell {...props} action={action} side="l" />
        <SideCell {...props} action={action} side="r" />
      </div>
      <div style={{ ...hint, margin: '6px 0' }}>只传一侧时另一侧自动镜像；镜像后不好看再单独传另一侧。</div>
      <label style={{ ...label, fontSize: '12px', marginBottom: '6px' }}>
        <input
          type="checkbox"
          checked={action.size !== undefined}
          onChange={(e) => {
            // 先同步读出新值：edit 的回调排队后才执行，那时受控输入已被 React 复原
            const checked = e.target.checked;
            edit((f) => {
              const cur = f.actions[actionId];
              if (!cur) return {};
              const next: FigureAction = { ...cur };
              if (checked) next.size = f.size;
              else delete next.size;
              return { actions: { ...f.actions, [actionId]: next } };
            });
          }}
        />
        单独大小
        {action.size !== undefined ? (
          <SizeSlider value={action.size} onCommit={(size) => patchAction({ size })} />
        ) : (
          <span style={{ color: 'var(--tm-faint)' }}>（用默认 {fig.size}px）</span>
        )}
      </label>
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
        <label style={{ ...label, fontSize: '12px' }}>
          CSS 动效
          <select
            value={action.motion}
            onChange={(e) => patchAction({ motion: e.target.value as Motion })}
            style={{ ...fieldInput, fontSize: '12px', padding: '3px 6px' }}
          >
            {(Object.keys(MOTION_LABELS) as Motion[]).map((m) => (
              <option key={m} value={m}>
                {MOTION_LABELS[m]}
              </option>
            ))}
          </select>
        </label>
        <span style={{ flex: 1 }} />
        <PreviewButton active={active} target={actionId} />
      </div>
    </div>
  );
};

/** 让桌面上的角色立刻播放某个动作 / 情境（只对正在使用的角色有效）。 */
export const PreviewButton: React.FC<{ active: boolean; target: string }> = ({ active, target }) => (
  <button
    type="button"
    style={{ ...smallButton, opacity: active ? 1 : 0.5 }}
    disabled={!active}
    title={active ? '让桌面上的角色播放一下' : '先把这个角色设为桌面角色'}
    onClick={() => window.figuresAPI?.preview(target)}
  >
    ▶ 桌面预览
  </button>
);

/** 动作列表 + 添加。 */
const ActionsEditor: React.FC<EditorProps> = (props) => {
  const { info, edit } = props;
  const [newName, setNewName] = useState('');
  const ids = Object.keys(info.figure.actions);

  const add = () => {
    const name = newName.trim() || `动作${ids.length + 1}`;
    edit((f) => {
      const id = newItemId(name, 'action', Object.keys(f.actions));
      return { actions: { ...f.actions, [id]: { name, files: {}, motion: 'none' } } };
    }, `已添加动作「${name}」，记得上传它的动画`);
    setNewName('');
  };

  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '12px' }}>
        {ids.map((id) => (
          <ActionCard key={id} {...props} actionId={id} />
        ))}
        <div
          style={{
            ...card,
            padding: '16px',
            borderStyle: 'dashed',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            gap: '10px',
            minHeight: '160px',
          }}
        >
          <div style={{ fontWeight: 600, fontSize: '14px', color: 'var(--tm-text)' }}>＋ 添加动作</div>
          <div style={hint}>比如「吃披萨」「伸懒腰」，添加后上传动画，再到「情境」「行为」「食物」里用它。</div>
          <input
            value={newName}
            maxLength={20}
            placeholder="动作名字"
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && add()}
            style={fieldInput}
          />
          <button type="button" style={button('primary')} onClick={add}>
            添加
          </button>
        </div>
      </div>
      <p style={{ ...hint, marginTop: '12px' }}>
        支持 GIF / APNG / 动图 WebP（自动循环播放），也可以用静态 PNG / JPG；单个文件最大 20 MB。可以直接把图片拖到格子上。
      </p>
    </div>
  );
};

export default ActionsEditor;
