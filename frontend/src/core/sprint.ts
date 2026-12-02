import { computeTaskTimeStats, extractJson, formatMinutes, type TaskTimeStats, type WorkNote } from './ai';

/**
 * 任务的 Sprint 计时：
 * - 总时长（task.totalDuration / 全部工作笔记）一直累加，从不清零；
 * - Sprint 时长只算 task.sprintStartedAt 之后写下的工作笔记，“启动新 Sprint”时把起点挪到现在，即归零。
 * 没有 sprintStartedAt 的任务（旧数据）当作从第一条笔记起就是第一个 Sprint。
 */

export interface SprintNote {
  id: string;
  /** 这一轮 Sprint 的起点（ISO），没有起点的第一轮为 null。 */
  sprintStartedAt: string | null;
  generatedAt: string;
  /** 生成时这一轮的用时与番茄钟数，方便以后回看。 */
  minutes: number;
  sessions: number;
  notesCount: number;
  text: string;
  byAi: boolean;
}

export interface SprintTask {
  title: string;
  type: string;
  status: string;
  summaries?: WorkNote[];
  sprintStartedAt?: string;
  sprintCount?: number;
  sprintNotes?: SprintNote[];
}

/** 当前 Sprint 是第几轮（从 1 开始）。 */
export function sprintNumber(task: Pick<SprintTask, 'sprintCount'>): number {
  return Math.max(1, task.sprintCount ?? 1);
}

/** 当前 Sprint 内的工作笔记。 */
export function currentSprintNotes(task: Pick<SprintTask, 'summaries' | 'sprintStartedAt'>): WorkNote[] {
  const notes = task.summaries ?? [];
  if (!task.sprintStartedAt) return notes;
  const start = new Date(task.sprintStartedAt).getTime();
  return notes.filter((n) => new Date(n.timestamp).getTime() >= start);
}

export function currentSprintStats(task: Pick<SprintTask, 'summaries' | 'sprintStartedAt'>): TaskTimeStats {
  return computeTaskTimeStats(currentSprintNotes(task));
}

/** 启动新 Sprint 后要写回任务的字段：Sprint 计时归零，总时长不动。 */
export function newSprintPatch(task: Pick<SprintTask, 'sprintCount'>): Pick<SprintTask, 'sprintStartedAt' | 'sprintCount'> {
  return { sprintStartedAt: new Date().toISOString(), sprintCount: sprintNumber(task) + 1 };
}

/** 当前 Sprint 已保存的 Note（同一轮重新生成会覆盖）。 */
export function currentSprintNote(task: Pick<SprintTask, 'sprintNotes' | 'sprintStartedAt'>): SprintNote | undefined {
  const start = task.sprintStartedAt ?? null;
  return task.sprintNotes?.find((n) => n.sprintStartedAt === start);
}

/** 把新生成的 Note 放进列表，替换同一轮旧的那条。 */
export function upsertSprintNote(list: SprintNote[] | undefined, note: SprintNote): SprintNote[] {
  return [...(list ?? []).filter((n) => n.sprintStartedAt !== note.sprintStartedAt), note];
}

const fmtTime = (iso: string) =>
  new Date(iso).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

function header(task: SprintTask, stats: TaskTimeStats, totalMinutes: number): string {
  const range = task.sprintStartedAt ? `${fmtTime(task.sprintStartedAt)} 起` : '从任务开始起';
  return [
    `# ${task.title} · Sprint ${sprintNumber(task)} Note`,
    `时间：${range}，至 ${fmtTime(new Date().toISOString())}`,
    `本 Sprint 用时：${formatMinutes(stats.totalMinutes)}，${stats.sessions} 个番茄钟${
      stats.interruptedSessions ? `（中断 ${stats.interruptedSessions} 个）` : ''
    }；任务累计用时：${formatMinutes(totalMinutes)}`,
  ].join('\n');
}

function notesList(notes: WorkNote[]): string {
  return [...notes]
    .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
    .map((n) => `- ${fmtTime(n.timestamp)}（${n.duration} 分钟${n.completed ? '' : '，中断'}）：${n.summary?.trim() || '（没写笔记）'}`)
    .join('\n');
}

const SPRINT_SCHEMA = {
  type: 'object',
  properties: {
    done: { type: 'array', items: { type: 'string' }, description: '本 Sprint 做成了什么' },
    problems: { type: 'array', items: { type: 'string' }, description: '遇到的问题或卡点' },
    next: { type: 'array', items: { type: 'string' }, description: '下个 Sprint 的计划' },
  },
  required: ['done', 'problems', 'next'],
  additionalProperties: false,
} as const;

const SPRINT_PROMPT = `你是桌面应用“时间管理小精灵”里的助手，帮用户给一个任务写本轮 Sprint 的 Sprint Note。
你会收到任务信息和本轮 Sprint 里每个番茄钟结束时写下的工作笔记（按时间排序）。
请用简洁的中文总结：
- done：本 Sprint 做成了什么，每条一句话；
- problems：遇到的问题、卡点或反复出现的中断原因；
- next：下个 Sprint 具体可执行的计划。
只根据笔记内容总结，不要编造，不要写用时数字。每个列表最多 5 条，没有就返回空数组。
只输出 JSON：{"done":[],"problems":[],"next":[]}`;

const list = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim()).slice(0, 5) : [];

const section = (title: string, items: string[]) => `## ${title}\n${items.length ? items.map((i) => `- ${i}`).join('\n') : '- 无'}`;

/**
 * 生成当前 Sprint 的 Note。用时数字在本地算好；配置了 AI 时由 AI 把笔记整理成
 * 完成 / 问题 / 下一步，否则直接列出本轮的工作笔记。
 */
export async function generateSprintNote(
  task: SprintTask & { totalDuration?: number },
  useAi: boolean,
): Promise<SprintNote> {
  const notes = currentSprintNotes(task);
  const stats = computeTaskTimeStats(notes);
  const total = task.totalDuration ?? computeTaskTimeStats(task.summaries ?? []).totalMinutes;
  const head = header(task, stats, total);
  let body: string;
  let byAi = false;

  if (useAi && window.aiAPI && notes.length > 0) {
    const statusText = task.status === 'completed' ? '已完成' : task.status === 'in_progress' ? '进行中' : '待办';
    const result = await window.aiAPI.complete({
      system: SPRINT_PROMPT,
      user: `任务：${task.title}（类型：${task.type || '未分类'}，状态：${statusText}）\n\n本 Sprint 的工作笔记：\n${notesList(notes)}`,
      jsonSchema: SPRINT_SCHEMA as unknown as Record<string, unknown>,
    });
    if (!result.ok) throw new Error(result.error);
    const raw = (extractJson(result.text) ?? {}) as Record<string, unknown>;
    body = [section('✅ 完成', list(raw.done)), section('⚠️ 问题', list(raw.problems)), section('👉 下个 Sprint', list(raw.next))].join(
      '\n\n',
    );
    byAi = true;
  } else {
    body = `## 工作记录\n${notes.length ? notesList(notes) : '- 本 Sprint 还没有番茄钟记录'}`;
  }

  return {
    id: Date.now().toString(),
    sprintStartedAt: task.sprintStartedAt ?? null,
    generatedAt: new Date().toISOString(),
    minutes: stats.totalMinutes,
    sessions: stats.sessions,
    notesCount: notes.length,
    text: `${head}\n\n${body}`,
    byAi,
  };
}
