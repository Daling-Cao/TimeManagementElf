import type { FoodKind } from '../pet/petAPI';

/**
 * 喂猫奖励（桌面版）：
 *   · 'treat'  猫条 ×1 —— 一次完整的番茄钟倒计时走完，并且工作记录已写入
 *   · 'kibble' 猫粮 ×1 小包（够吃 2 次）—— 完成一个任务
 *
 * key 标识"哪一次"（会话 id / 任务 id），主进程按 key 去重：
 * 任务反复勾选完成、总结重复保存都不会重复发放。纯网页环境没有小猫，直接忽略。
 */
export function awardCatFood(kind: FoodKind, key: string): void {
  try {
    window.petAPI?.awardFood(kind, key);
  } catch {
    /* 奖励失败不能影响记录本身 */
  }
}

export const awardTreatForSession = (sessionId: string) => awardCatFood('treat', `session:${sessionId}`);
export const awardKibbleForTask = (taskId: string) => awardCatFood('kibble', `task:${taskId}`);
