import { useSyncExternalStore } from 'react';

// 任务类型 = vtime 里的记时分类（默认名字与 vtime 的 Starred 列表一致），
// 之后按类型汇总用时就能直接对上 vtime 的行。
// 用户可以在“任务类型管理”里增删改，列表存在 localStorage['taskTypes']，没存过就用默认列表。
export const DEFAULT_TASK_TYPES: readonly string[] = [
  '04_Meetings',
  '03_Sonstiges',
  'Krankheit',
  'Sonderurlaub',
  'Urlaub',
  '02_CoachingVonKollegen_Wissensaustausch',
  '05_Chapter-Arbeit',
  'Feature',
  'QA',
  'Sprint Orga',
  'Firmenversammlung',
  '08_Übergreifende Veranstaltungen',
  'QA und Test-Support',
  'vLearn',
];

/** 新任务默认选这个类型；它被删掉时退回列表第一项。 */
export const DEFAULT_TASK_TYPE = 'Feature';

const KEY = 'taskTypes';
const listeners = new Set<() => void>();

// useSyncExternalStore 要求快照引用稳定：只在原始字符串变化时重新解析。
let cachedRaw: string | null | undefined;
let cachedList: readonly string[] = DEFAULT_TASK_TYPES;

function readRaw(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** 去空白、去空、去重（保持顺序）。 */
export function cleanTaskTypes(list: readonly unknown[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const name = item.trim();
    if (!name || name === 'custom' || seen.has(name)) continue;
    seen.add(name);
    out.push(name);
  }
  return out;
}

export function getTaskTypes(): readonly string[] {
  const raw = readRaw();
  if (raw === cachedRaw) return cachedList;
  cachedRaw = raw;
  cachedList = DEFAULT_TASK_TYPES;
  if (raw !== null) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) cachedList = cleanTaskTypes(parsed);
    } catch {
      /* 存坏了就用默认列表 */
    }
  }
  return cachedList;
}

export function setTaskTypes(list: readonly string[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(cleanTaskTypes(list)));
  } catch {
    /* 存不下也照样通知，当前窗口里生效 */
  }
  listeners.forEach(l => l());
}

export function resetTaskTypes(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  listeners.forEach(l => l());
}

export function getDefaultTaskType(): string {
  const list = getTaskTypes();
  return list.includes(DEFAULT_TASK_TYPE) ? DEFAULT_TASK_TYPE : list[0] ?? DEFAULT_TASK_TYPE;
}

export const isKnownTaskType = (type: string | undefined | null): boolean =>
  !!type && getTaskTypes().includes(type);

// 其他窗口（同源）改了类型列表时同步
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === KEY || e.key === null) listeners.forEach(l => l());
  });
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export function useTaskTypes(): readonly string[] {
  return useSyncExternalStore(subscribe, getTaskTypes);
}
