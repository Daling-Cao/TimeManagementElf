import { useSyncExternalStore } from 'react';

/**
 * 主窗口界面主题（与桌宠角色包 src/pet/figure.ts 无关）。
 * 主题只是 <html data-ui-theme="..."> 上的一组 --tm-* CSS 变量，定义在 src/styles/themes.css。
 */
export const UI_THEMES = [
  { id: 'macaron', name: '奶油马卡龙', icon: '🍑' },
  { id: 'pixel', name: '像素猫咪', icon: '👾' },
  { id: 'nightelf', name: '暗夜精灵', icon: '🦇' },
  { id: 'journal', name: '手账贴纸', icon: '📒' },
  { id: 'classic', name: '经典简洁', icon: '⬜' },
] as const;

export type UiThemeId = (typeof UI_THEMES)[number]['id'];

const KEY = 'ui-theme';
const DEFAULT: UiThemeId = 'macaron';
const listeners = new Set<() => void>();

const isTheme = (v: unknown): v is UiThemeId => UI_THEMES.some(t => t.id === v);

export function getUiTheme(): UiThemeId {
  try {
    const v = localStorage.getItem(KEY);
    return isTheme(v) ? v : DEFAULT;
  } catch {
    return DEFAULT;
  }
}

export function applyUiTheme(id: UiThemeId = getUiTheme()) {
  document.documentElement.dataset.uiTheme = id;
}

export function setUiTheme(id: UiThemeId) {
  try { localStorage.setItem(KEY, id); } catch { /* 存不了也照样切换 */ }
  applyUiTheme(id);
  listeners.forEach(l => l());
}

// 其他窗口（同源）切换主题时同步
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    applyUiTheme();
    listeners.forEach(l => l());
  });
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export function useUiTheme(): UiThemeId {
  return useSyncExternalStore(subscribe, getUiTheme);
}
