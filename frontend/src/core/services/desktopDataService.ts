type StoredList = unknown[];

const TASKS_KEY = 'tasks';
const HISTORY_KEY = 'tomatoSessions';
/**
 * 同时存进数据文件夹 settings.json 的用户设置（localStorage 键）。
 * localStorage 换安装位置 / 新版本后可能是空的，数据文件夹里的这份才是准的。
 * vtimeMeetingOverrides 属于已移除的 vtime 页，仍保留在这里：settings.json 是整份覆盖写入的，
 * 去掉这个键会抹掉用户以前存的规则。
 */
export const SETTINGS_KEYS = ['taskTypes', 'vtimeMeetingOverrides'] as const;
const isSettingsKey = (key: string) => (SETTINGS_KEYS as readonly string[]).includes(key);

/** 从 localStorage 收集要保存的设置（值是 JSON 字符串，存成解析后的值；坏的跳过）。 */
function collectSettings(getItem: (key: string) => string | null): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of SETTINGS_KEYS) {
    const raw = getItem(key);
    if (raw === null) continue;
    try {
      out[key] = JSON.parse(raw);
    } catch {
      /* 坏数据不写进文件 */
    }
  }
  return out;
}

/** 把文件里的设置写回 localStorage；文件里没有的键删掉（= 用默认值）。 */
function applySettings(
  settings: Record<string, unknown>,
  setItem: (key: string, value: string) => void,
  removeItem: (key: string) => void,
) {
  for (const key of SETTINGS_KEYS) {
    if (key in settings) setItem(key, JSON.stringify(settings[key]));
    else removeItem(key);
  }
}

/** 通知本窗口里监听 storage 的地方（任务类型列表）重新读取。 */
function notifySettingsChanged() {
  for (const key of SETTINGS_KEYS) {
    window.dispatchEvent(new StorageEvent('storage', { key }));
  }
}

function parseList(value: string | null): StoredList | null {
  if (value === null) return null;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function reportSaveError(kind: string, error: unknown) {
  console.error(`保存${kind}到桌面数据文件失败:`, error);
}

export async function bootstrapDesktopData(): Promise<void> {
  const api = window.dataAPI;
  if (!api) return;

  const nativeSetItem = Storage.prototype.setItem;
  const nativeRemoveItem = Storage.prototype.removeItem;
  const loaded = await api.load();

  const localTasks = parseList(localStorage.getItem(TASKS_KEY));
  const localHistory = parseList(localStorage.getItem(HISTORY_KEY));

  if (loaded.tasks !== null) {
    nativeSetItem.call(localStorage, TASKS_KEY, JSON.stringify(loaded.tasks));
    await api.saveTasks(loaded.tasks);
  } else if (localTasks !== null) {
    await api.saveTasks(localTasks);
  } else {
    await api.saveTasks([]);
  }

  if (loaded.history !== null) {
    nativeSetItem.call(localStorage, HISTORY_KEY, JSON.stringify(loaded.history));
    await api.saveHistory(loaded.history);
  } else if (localHistory !== null) {
    await api.saveHistory(localHistory);
  } else {
    await api.saveHistory([]);
  }

  // 设置：数据文件夹里有 settings.json 就以它为准；没有（旧版本升级上来）就把当前 localStorage 里的存进去
  const nativeGetItem = (key: string) => localStorage.getItem(key);
  const nativeSet = (key: string, value: string) => nativeSetItem.call(localStorage, key, value);
  const nativeRemove = (key: string) => nativeRemoveItem.call(localStorage, key);
  if (loaded.settings) {
    applySettings(loaded.settings, nativeSet, nativeRemove);
  } else {
    await api.saveSettings(collectSettings(nativeGetItem));
  }

  let tasksTimer: number | undefined;
  let historyTimer: number | undefined;
  let settingsTimer: number | undefined;

  const scheduleSettingsSave = () => {
    window.clearTimeout(settingsTimer);
    settingsTimer = window.setTimeout(() => {
      api.saveSettings(collectSettings(nativeGetItem)).catch((error) => reportSaveError('设置', error));
    }, 150);
  };

  const scheduleSave = (key: string, value: string | null) => {
    const list = parseList(value) ?? [];
    if (key === TASKS_KEY) {
      window.clearTimeout(tasksTimer);
      tasksTimer = window.setTimeout(() => {
        api.saveTasks(list).catch((error) => reportSaveError('任务', error));
      }, 150);
    } else if (key === HISTORY_KEY) {
      window.clearTimeout(historyTimer);
      historyTimer = window.setTimeout(() => {
        api.saveHistory(list).catch((error) => reportSaveError('历史', error));
      }, 150);
    }
  };

  Storage.prototype.setItem = function setItem(key: string, value: string) {
    nativeSetItem.call(this, key, value);
    if (this === localStorage && (key === TASKS_KEY || key === HISTORY_KEY)) {
      scheduleSave(key, value);
    } else if (this === localStorage && isSettingsKey(key)) {
      scheduleSettingsSave();
    }
  };

  Storage.prototype.removeItem = function removeItem(key: string) {
    nativeRemoveItem.call(this, key);
    if (this === localStorage && (key === TASKS_KEY || key === HISTORY_KEY)) {
      scheduleSave(key, null);
    } else if (this === localStorage && isSettingsKey(key)) {
      scheduleSettingsSave();
    }
  };

  api.onRootChanged(async () => {
    try {
      const next = await api.load();
      const tasks = next.tasks ?? [];
      const history = next.history ?? [];
      nativeSetItem.call(localStorage, TASKS_KEY, JSON.stringify(tasks));
      nativeSetItem.call(localStorage, HISTORY_KEY, JSON.stringify(history));
      if (next.settings) {
        applySettings(next.settings, nativeSet, nativeRemove);
      } else {
        // 新文件夹里还没有设置：沿用当前的，存一份过去
        await api.saveSettings(collectSettings(nativeGetItem));
      }
      notifySettingsChanged();
      window.dispatchEvent(new Event('focus'));
    } catch (error) {
      console.error('切换桌面数据文件夹失败:', error);
    }
  });
}
