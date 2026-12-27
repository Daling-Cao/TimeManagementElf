// “今天”是哪一天。单独成文件、没有任何依赖，台历窗口等轻量页面可以直接用，
// 不会把番茄钟等状态仓库带进去。

// 凌晨 4 点前仍算“前一天”：熬夜到 1 点再打开电脑，不应该被当成新的一天来规划。
const DAY_START_HOUR = 4;

export function planDayKey(now: Date = new Date()): string {
  const d = new Date(now.getTime() - DAY_START_HOUR * 60 * 60 * 1000);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}
