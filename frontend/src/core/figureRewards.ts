import type { RewardTrigger } from '../pet/figure';

/**
 * 喂食奖励（桌面版）：主窗口只上报"时机"，发什么食物由当前角色的 figure.json 决定。
 *   · 'pomodoro' —— 一次完整的番茄钟倒计时走完，并且工作记录已写入
 *   · 'task'     —— 完成一个任务
 *   · 'sprint'   —— 用户启动新 Sprint（结束上一轮，且上一轮有工作时长）
 *
 * key 标识"哪一次"，主进程按 trigger+key 去重：重复勾选 / 重复保存不会重复发放。
 * 纯网页环境没有宠物，直接忽略。
 */
export function awardReward(trigger: RewardTrigger, key: string): void {
  try {
    window.petAPI?.award(trigger, key);
  } catch {
    /* 奖励失败不能影响记录本身 */
  }
}

export const rewardForSession = (sessionId: string) => awardReward('pomodoro', `session:${sessionId}`);
export const rewardForTask = (taskId: string) => awardReward('task', `task:${taskId}`);
export const rewardForSprint = (taskId: string, startedAt: string | null | undefined, sprintMinutes: number) => {
  if (!(sprintMinutes > 0)) return;
  awardReward('sprint', `sprint:${taskId}:${startedAt ?? 'start'}`);
};
