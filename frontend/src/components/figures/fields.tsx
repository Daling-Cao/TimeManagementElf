// 角色设置页共用的小控件：失焦才保存的输入框、大小滑块、动作多选、图片上传按钮。
import React, { useEffect, useRef, useState } from 'react';
import type { Figure } from '../../pet/figure';
import { MAX_FIGURE_SIZE, MIN_FIGURE_SIZE } from '../../pet/figure';
import { IMAGE_ACCEPT, fieldInput, hint } from './ui';

/** 文字输入：本地草稿，失焦或回车时提交（值没变不提交）。 */
export const TextField: React.FC<{
  value: string;
  maxLength: number;
  onCommit: (value: string) => void;
  placeholder?: string;
  width?: string;
  multiline?: boolean;
}> = ({ value, maxLength, onCommit, placeholder, width, multiline }) => {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    if (draft.trim() !== value) onCommit(draft.trim());
  };
  const style: React.CSSProperties = { ...fieldInput, width: width ?? '160px', boxSizing: 'border-box' };
  return multiline ? (
    <textarea
      value={draft}
      maxLength={maxLength}
      placeholder={placeholder}
      rows={2}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      style={{ ...style, resize: 'vertical', fontFamily: 'inherit' }}
    />
  ) : (
    <input
      value={draft}
      maxLength={maxLength}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      style={style}
    />
  );
};

/** 整数输入：失焦或回车时夹到 [min, max] 后提交。 */
export const NumberField: React.FC<{
  value: number;
  min: number;
  max: number;
  onCommit: (value: number) => void;
}> = ({ value, min, max, onCommit }) => {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const n = Number(draft);
    const next = Number.isFinite(n) && draft.trim() !== '' ? Math.min(max, Math.max(min, Math.round(n))) : value;
    setDraft(String(next));
    if (next !== value) onCommit(next);
  };
  return (
    <input
      type="number"
      min={min}
      max={max}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      style={{ ...fieldInput, width: '64px' }}
    />
  );
};

/** 大小滑块（60–400 px）：拖动时只改本地值，松手 / 失焦时才保存。 */
export const SizeSlider: React.FC<{ value: number; onCommit: (value: number) => void }> = ({ value, onCommit }) => {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    if (draft !== value) onCommit(draft);
  };
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
      <input
        type="range"
        min={MIN_FIGURE_SIZE}
        max={MAX_FIGURE_SIZE}
        step={10}
        value={draft}
        onChange={(e) => setDraft(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
        style={{ width: '110px' }}
      />
      <span style={{ fontSize: '12px', color: 'var(--tm-muted)', width: '44px' }}>{draft}px</span>
    </span>
  );
};

/**
 * 多选动作：每个动作一个可以点选的小标签。
 * 没有动作文件的动作也能选（标「无文件」），播放时会被跳过。
 */
export const ActionPicker: React.FC<{
  figure: Figure;
  value: string[];
  /** 点了某个动作（选中 ↔ 取消）；调用方用 toggleId 在最新的列表上切换 */
  onToggle: (id: string) => void;
  /** 一个都没选时显示的说明 */
  emptyLabel?: string;
}> = ({ figure, value, onToggle, emptyLabel }) => {
  const ids = Object.keys(figure.actions);
  if (!ids.length) return <span style={hint}>还没有动作，先在「动作」里添加</span>;
  return (
    <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: '4px', alignItems: 'center' }}>
      {ids.map((id) => {
        const on = value.includes(id);
        const a = figure.actions[id];
        const noFile = !a.files.l && !a.files.r;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={on}
            title={noFile ? `${a.name}（${id}）：还没有动画文件，播放时会跳过` : `${a.name}（${id}）`}
            onClick={() => onToggle(id)}
            style={{
              padding: '2px 8px',
              borderRadius: 'var(--tm-r-sm)',
              fontSize: '12px',
              cursor: 'pointer',
              border: on ? '1px solid var(--tm-primary)' : '1px solid var(--tm-border-strong)',
              backgroundColor: on ? 'var(--tm-primary-soft)' : 'var(--tm-surface)',
              color: on ? 'var(--tm-primary-strong)' : noFile ? 'var(--tm-faint)' : 'var(--tm-text-2)',
              fontWeight: on ? 600 : 400,
            }}
          >
            {on ? '✓ ' : ''}
            {a.name}
          </button>
        );
      })}
      {!value.length && emptyLabel && <span style={hint}>（{emptyLabel}）</span>}
    </span>
  );
};

/** 上传按钮 + 隐藏的文件框；拖放由调用方处理。 */
export const UploadButton: React.FC<{
  text: string;
  style: React.CSSProperties;
  onFile: (file: File) => void;
}> = ({ text, style, onFile }) => {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" style={style} onClick={() => ref.current?.click()}>
        {text}
      </button>
      <input
        ref={ref}
        type="file"
        accept={IMAGE_ACCEPT}
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onFile(file);
        }}
      />
    </>
  );
};
