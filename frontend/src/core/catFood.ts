import type { RewardTrigger } from '../pet/figure';

/**
 * 喂食奖励（桌面版）：主窗口只上报"时机"，发什么食物由当前角色的 figure.json 决定。
 *   · 'pomodoro' —— 一次完整的番茄钟倒计时走完，并且工作记录已写入
 *   · 'task'     —— 完成一个任务
 *
 * key 标识"哪一次"（会话 id / 任务 id），主进程按 key 去重：
 * 任务反复勾选完成、总结重复保存都不会重复发放。纯网页环境没有宠物，直接忽略。
 */
export function awardFood(trigger: RewardTrigger, key: string): void {
  try {
    window.petAPI?.award(trigger, key);
  } catch {
    /* 奖励失败不能影响记录本身 */
  }
}

export const awardTreatForSession = (sessionId: string) => awardFood('pomodoro', `session:${sessionId}`);
export const awardKibbleForTask = (taskId: string) => awardFood('task', `task:${taskId}`);
