import React from 'react';
import { UI_THEMES, setUiTheme, useUiTheme, type UiThemeId } from '../core/uiTheme';

/** 导航栏里的界面主题切换（四个页面共用）。 */
const UiThemeSwitcher: React.FC = () => {
  const theme = useUiTheme();
  return (
    <label className="tm-theme-switch" title="切换界面主题">
      <span aria-hidden="true">🎨</span>
      <select
        aria-label="界面主题"
        value={theme}
        onChange={(e) => setUiTheme(e.target.value as UiThemeId)}
      >
        {UI_THEMES.map(t => (
          <option key={t.id} value={t.id}>{t.icon} {t.name}</option>
        ))}
      </select>
    </label>
  );
};

export default UiThemeSwitcher;
