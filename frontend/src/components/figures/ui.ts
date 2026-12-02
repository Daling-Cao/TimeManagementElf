// 角色设置页（#/figures）共用的样式和小工具。样式只用 --tm-* 变量。
import type React from 'react';
import type { Figure, FigureInfo } from '../../pet/figure';
import type { FigurePatch, FigureResult } from '../../pet/petAPI';

/** 由最新的角色内容算出要提交的修改（页面按顺序排队提交，不会用到过期的数据）。 */
export type FigureEdit = (mutate: (fig: Figure) => FigurePatch, ok?: string) => void;

/** 排队执行一个 figuresAPI 调用（上传 / 移除文件…），结果和错误显示在页面上。 */
export type FigureCall = (task: () => Promise<FigureResult<FigureInfo>>, ok?: string) => void;

/** 编辑区各部分共用的参数。 */
export interface EditorProps {
  info: FigureInfo;
  /** 这个角色是不是桌面上正在用的（桌面预览、库存只对它有效） */
  active: boolean;
  edit: FigureEdit;
  call: FigureCall;
  /** 显示一条错误（比如上传前的检查） */
  fail: (message: string) => void;
}

export const card: React.CSSProperties = {
  backgroundColor: 'var(--tm-surface)',
  borderRadius: 'var(--tm-r-lg)',
  border: '1px solid var(--tm-border)',
  boxShadow: 'var(--tm-shadow-sm)',
};

export const button = (variant: 'primary' | 'plain' | 'danger' = 'plain'): React.CSSProperties => ({
  padding: '6px 12px',
  borderRadius: 'var(--tm-r-md)',
  fontSize: '13px',
  cursor: 'pointer',
  whiteSpace: 'nowrap',
  flexShrink: 0,
  border: variant === 'plain' ? '1px solid var(--tm-border-strong)' : '1px solid transparent',
  backgroundColor:
    variant === 'primary' ? 'var(--tm-primary)' : variant === 'danger' ? 'var(--tm-danger-soft)' : 'var(--tm-surface)',
  color: variant === 'primary' ? 'var(--tm-on-color)' : variant === 'danger' ? 'var(--tm-danger-strong)' : 'var(--tm-text-2)',
});

export const smallButton: React.CSSProperties = { ...button(), padding: '3px 8px', fontSize: '12px' };

export const fieldInput: React.CSSProperties = {
  padding: '5px 8px',
  border: '1px solid var(--tm-border-strong)',
  borderRadius: 'var(--tm-r-md)',
  backgroundColor: 'var(--tm-input-bg)',
  color: 'var(--tm-text)',
  fontSize: '13px',
};

export const label: React.CSSProperties = {
  fontSize: '13px',
  color: 'var(--tm-text-2)',
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
};

export const hint: React.CSSProperties = { fontSize: '12px', color: 'var(--tm-faint)', lineHeight: 1.6 };

/** 透明图片的棋盘格背景 */
export const checkerboard: React.CSSProperties = {
  backgroundColor: 'var(--tm-surface)',
  backgroundImage:
    'linear-gradient(45deg,var(--tm-surface-alt) 25%,transparent 25%),linear-gradient(-45deg,var(--tm-surface-alt) 25%,transparent 25%),linear-gradient(45deg,transparent 75%,var(--tm-surface-alt) 75%),linear-gradient(-45deg,transparent 75%,var(--tm-surface-alt) 75%)',
  backgroundSize: '16px 16px',
  backgroundPosition: '0 0,0 8px,8px -8px,-8px 0',
};

export const IMAGE_ACCEPT = '.gif,.png,.apng,.webp,.jpg,.jpeg,image/gif,image/png,image/apng,image/webp,image/jpeg';
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

/** 读上传的图片：内容 + 由文件名得到的扩展名（主进程再按 magic bytes 检查）。 */
export async function readImageFile(file: File): Promise<{ data: Uint8Array; ext: string }> {
  const raw = (file.name.split('.').pop() || '').toLowerCase();
  const ext = raw === 'jpeg' ? 'jpg' : raw === 'apng' ? 'png' : raw;
  if (!['gif', 'png', 'webp', 'jpg'].includes(ext)) throw new Error('只能使用 GIF / PNG / WebP / JPG 图片');
  if (file.size > MAX_IMAGE_BYTES) throw new Error('图片不能超过 20 MB');
  return { data: new Uint8Array(await file.arrayBuffer()), ext };
}

/** 列表里有 id 就去掉，没有就加到末尾。 */
export function toggleId(list: readonly string[] | undefined, id: string): string[] {
  const cur = list ?? [];
  return cur.includes(id) ? cur.filter((v) => v !== id) : [...cur, id];
}
