// localStorage['tasks'] 的读写。单独成文件，好让台历窗口读任务时不带进番茄钟等状态仓库。
import { readStoredList } from './services/storedList';
import type { PlanTask } from './dailyPlan';

const TASKS_KEY = 'tasks';

export function readTasks(): PlanTask[] {
  return readStoredList<PlanTask>(TASKS_KEY);
}

export function writeTasks(tasks: PlanTask[]): void {
  localStorage.setItem(TASKS_KEY, JSON.stringify(tasks));
  // 任务页只在 focus 时重新读取 localStorage；不通知的话它会用旧列表把这里的改动覆盖掉。
  window.dispatchEvent(new Event('focus'));
}
