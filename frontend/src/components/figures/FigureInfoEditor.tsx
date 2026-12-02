// 角色设置页「基本信息」和「文字」两部分。
import React from 'react';
import { DEFAULT_FIGURE_SIZE } from '../../pet/figure';
import { SizeSlider, TextField } from './fields';
import type { EditorProps } from './ui';
import { hint, label } from './ui';

const grid: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'max-content 1fr',
  gap: '10px 14px',
  alignItems: 'center',
};

/** 名字、版本、作者、说明、称呼、大小、像素风。 */
const FigureInfoEditor: React.FC<EditorProps> = ({ info, edit }) => {
  const fig = info.figure;
  return (
    <div style={grid}>
      <span style={label}>名字</span>
      <TextField value={fig.name} maxLength={40} onCommit={(name) => edit(() => ({ name }), '名字已保存')} />
      <span style={label}>版本</span>
      <span style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
        <TextField value={fig.version} maxLength={20} width="100px" onCommit={(version) => edit(() => ({ version }))} />
        <span style={hint}>导出给别人时用来区分新旧，例如 1.0.1</span>
      </span>
      <span style={label}>作者</span>
      <TextField value={fig.author} maxLength={40} onCommit={(author) => edit(() => ({ author }))} />
      <span style={label}>说明</span>
      <TextField
        value={fig.description}
        maxLength={200}
        width="100%"
        multiline
        onCommit={(description) => edit(() => ({ description }))}
      />
      <span style={label}>称呼</span>
      <span style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
        <TextField
          value={fig.texts.noun}
          maxLength={12}
          width="100px"
          onCommit={(noun) => edit((f) => ({ texts: { ...f.texts, noun } }))}
        />
        <span style={hint}>菜单和提示里这样叫它，例如「🙈 隐藏{fig.texts.noun}」</span>
      </span>
      <span style={label}>默认大小</span>
      <SizeSlider value={fig.size ?? DEFAULT_FIGURE_SIZE} onCommit={(size) => edit(() => ({ size }))} />
      <span style={label}>像素风</span>
      <label style={{ ...label, gap: '6px' }}>
        <input
          type="checkbox"
          checked={fig.pixelated}
          onChange={(e) => {
            // 先同步读出新值：edit 的回调排队后才执行，那时受控输入已被 React 复原
            const pixelated = e.target.checked;
            edit(() => ({ pixelated }));
          }}
        />
        放大时保持像素清晰（适合像素画）
      </label>
    </div>
  );
};

/** 菜单里的文字：喂食、逗它。留空 = 用称呼生成的默认文字。 */
export const TextsEditor: React.FC<EditorProps> = ({ info, edit }) => {
  const t = info.figure.texts;
  return (
    <div style={grid}>
      <span style={label}>喂食菜单</span>
      <span style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
        <TextField
          value={t.feedMenu}
          maxLength={24}
          placeholder={`🍖 喂${t.noun}`}
          onCommit={(feedMenu) => edit((f) => ({ texts: { ...f.texts, feedMenu } }))}
        />
        <span style={hint}>留空 = 「🍖 喂{t.noun}」</span>
      </span>
      <span style={label}>逗它菜单</span>
      <span style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
        <TextField
          value={t.teaseMenu}
          maxLength={24}
          placeholder={`🦋 逗${t.noun}模式`}
          onCommit={(teaseMenu) => edit((f) => ({ texts: { ...f.texts, teaseMenu } }))}
        />
        <span style={hint}>留空 = 「🦋 逗{t.noun}模式」</span>
      </span>
    </div>
  );
};

export default FigureInfoEditor;
