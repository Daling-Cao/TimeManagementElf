export {};

export interface DeskWeather {
  mode: 'auto' | 'city' | 'off';
  error?: string;
  place?: string;
  now?: { icon: string; text: string; temp: number };
  days?: Record<string, { icon: string; text: string; max: number; min: number; rain: number | null }>;
}

declare global {
  interface Window {
    /** 只在桌面版台历窗口里有（electron/preload.cjs）。 */
    deskAPI?: {
      /** 在主窗口里打开某个页面。 */
      open: (route: string) => void;
      menu: () => void;
      /** 事项列表是否展开；窗口高度由主进程跟着调整。 */
      getExpanded: () => Promise<boolean>;
      setExpanded: (expanded: boolean) => Promise<boolean>;
      weather: () => Promise<DeskWeather>;
      /** choice: 城市名、'auto' 或 'off'。 */
      setWeather: (choice: string) => Promise<DeskWeather>;
      /** 右键菜单里点了「天气设置」。 */
      onEditWeather: (cb: () => void) => () => void;
    };
  }
}
