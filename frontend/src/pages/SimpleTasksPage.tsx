import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTomatoStore } from '../core/store/tomatoStore';
import FloatingTomatoTimer from '../components/FloatingTomatoTimer';
import { parseStoredList } from '../core/services/storedList';
import { confirmDialog } from '../core/services/dialogs';
import TaskSummaryPanel from '../components/TaskSummaryPanel';
import SprintPanel from '../components/SprintPanel';
import { currentSprintStats, sprintNumber, type SprintNote, type SprintTask } from '../core/sprint';
import type { TaskAiSummary } from '../core/ai';
import { openDailyPlanner } from '../core/dailyPlan';
import { openTaskSearch } from '../core/taskSearch';
import { rewardForTask } from '../core/figureRewards';
import DueDatePicker from '../components/DueDatePicker';
import CalendarSelect from '../components/CalendarSelect';
import { DEFAULT_CALENDAR_ID } from '../core/calendars';
import { formatDueLabel, isOverdue, isUpcoming, todayKey } from '../core/schedule';

import UiThemeSwitcher from '../components/UiThemeSwitcher';
import TaskTypeOptions from '../components/TaskTypeOptions';
import TaskTypeManager from '../components/TaskTypeManager';
import { getDefaultTaskType } from '../core/taskTypes';

interface TomatoSummary {
  id: string;
  sessionId: string;
  summary: string;
  timestamp: string;
  duration: number;
  completed: boolean;
}

interface Task {
  id: string;
  title: string;
  status: 'pending' | 'in_progress' | 'completed';
  priority: 'low' | 'medium' | 'high';
  type: string;
  summaries?: TomatoSummary[];
  totalDuration?: number; // 总时长（分钟）
  completedSessions?: number; // 完成的番茄钟数量
  startedAt?: string; // 任务开始时间
  completedAt?: string; // 任务完成时间
  aiSummary?: TaskAiSummary; // AI 生成的工作笔记总结
  dueDate?: string; // 计划日期 YYYY-MM-DD
  calendarId?: string; // 放在哪个本地日历（没有 = 默认日历）
  sourceEventId?: string; // 由外部日历事件转来的
  sprintStartedAt?: string; // 当前 Sprint 起点（之后的番茄钟算进 Sprint 计时）
  sprintCount?: number; // 当前是第几个 Sprint
  sprintNotes?: SprintNote[]; // 生成过的 Sprint Note
}

const SimpleTasksPage: React.FC = () => {
  const navigate = useNavigate();
  // 只订阅 isRunning：解构整个 store 会让整页（含全部任务）每秒随倒计时重绘，切页和输入都会卡
  const isRunning = useTomatoStore((s) => s.isRunning);

  // 从 localStorage 加载任务
  const [tasks, setTasks] = useState<Task[]>(() => {
    const saved = parseStoredList<Task>(localStorage.getItem('tasks'));
    if (saved) return saved;
    return [
      {
        id: '1',
        title: '完成项目文档',
        status: 'pending',
        priority: 'high',
        type: 'Feature',
      },
      {
        id: '2',
        title: '学习 React Hooks',
        status: 'in_progress',
        priority: 'medium',
        type: 'vLearn',
      },
      {
        id: '3',
        title: '整理房间',
        status: 'completed',
        priority: 'low',
        type: '03_Sonstiges',
      },
    ];
  });

  // 过滤出当前活动的任务（排除今天之前完成的任务）
  const activeTasks = tasks.filter(task => {
    if (task.status !== 'completed') return true;
    if (!task.completedAt) return true; // 旧数据没有完成时间，保留显示
    
    const completedDate = new Date(task.completedAt);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    return completedDate >= today; // 只显示今天完成的任务
  });

  // 排在以后某天的任务单独放在下面（默认折叠），到那天再回到主列表
  const today = todayKey();
  const currentTasks = activeTasks.filter((t) => !isUpcoming(t, today));
  const upcomingTasks = activeTasks
    .filter((t) => isUpcoming(t, today))
    .sort((a, b) => (a.dueDate! < b.dueDate! ? -1 : a.dueDate! > b.dueDate! ? 1 : 0));
  const [showUpcoming, setShowUpcoming] = useState(false);
  const listedTasks = showUpcoming ? [...currentTasks, ...upcomingTasks] : currentTasks;

  const [newTask, setNewTask] = useState('');
  const [showDialog, setShowDialog] = useState(false);
  const [showTypeManager, setShowTypeManager] = useState(false);
  const [newTaskPriority, setNewTaskPriority] = useState<Task['priority']>('medium');
  const [newTaskType, setNewTaskType] = useState<string>(getDefaultTaskType);
  const [isCustomType, setIsCustomType] = useState(false);
  const [customTypeInput, setCustomTypeInput] = useState('');
  const [newTaskDue, setNewTaskDue] = useState('');
  const [newTaskCalendar, setNewTaskCalendar] = useState(DEFAULT_CALENDAR_ID);
  const [showDetailDialog, setShowDetailDialog] = useState(false);
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);

  // 编辑对话框状态
  const [showEditDialog, setShowEditDialog] = useState(false);
  const [editTask, setEditTask] = useState<Task | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editPriority, setEditPriority] = useState<Task['priority']>('medium');
  const [editType, setEditType] = useState<string>(getDefaultTaskType);
  const [editIsCustomType, setEditIsCustomType] = useState(false);
  const [editCustomTypeInput, setEditCustomTypeInput] = useState('');
  const [editDue, setEditDue] = useState('');
  const [editCalendar, setEditCalendar] = useState(DEFAULT_CALENDAR_ID);
  const [editError, setEditError] = useState('');

  // 一次性数据迁移：为旧的已完成任务补写 completedAt（优先用最后一条总结的时间）
  useEffect(() => {
    try {
      const migrated = tasks.map(task => {
        if (task.status === 'completed' && !task.completedAt) {
          let completedAt: string | undefined;
          if (task.summaries && task.summaries.length > 0) {
            const last = [...task.summaries]
              .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())[0];
            completedAt = last?.timestamp;
          } else {
            completedAt = new Date().toISOString();
          }
          return { ...task, completedAt };
        }
        return task;
      });

      const hasChanges = migrated.some((t, i) => t.completedAt !== tasks[i].completedAt);
      if (hasChanges) {
        setTasks(migrated);
      }
    } catch (err) {
      console.error('迁移任务 completedAt 字段时出错:', err);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 保存任务到 localStorage
  useEffect(() => {
    localStorage.setItem('tasks', JSON.stringify(tasks));
  }, [tasks]);

  // 监听页面焦点和 localStorage 变化，重新加载任务
  useEffect(() => {
    const handleFocus = () => {
      const loadedTasks = parseStoredList<Task>(localStorage.getItem('tasks'));
      if (loadedTasks) setTasks(loadedTasks);
    };

    const handleStorageChange = (e: StorageEvent) => {
      if (e.key !== 'tasks') return;
      const loadedTasks = parseStoredList<Task>(e.newValue);
      if (loadedTasks) setTasks(loadedTasks);
    };

    // 页面获得焦点时重新加载
    window.addEventListener('focus', handleFocus);
    // 监听 localStorage 变化（跨标签页）
    window.addEventListener('storage', handleStorageChange);

    return () => {
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('storage', handleStorageChange);
    };
  }, []);

  const openDialog = () => {
    setShowDialog(true);
  };

  const closeDialog = () => {
    setShowDialog(false);
    setNewTask('');
    setNewTaskPriority('medium');
    setNewTaskType(getDefaultTaskType());
    setIsCustomType(false);
    setCustomTypeInput('');
    setNewTaskDue('');
    setNewTaskCalendar(DEFAULT_CALENDAR_ID);
  };

  const addTask = () => {
    if (newTask.trim()) {
      const finalType = isCustomType ? customTypeInput.trim() || '其他' : newTaskType;
      const task: Task = {
        id: Date.now().toString(),
        title: newTask,
        status: 'pending',
        priority: newTaskPriority,
        type: finalType,
        summaries: [],
        totalDuration: 0,
        completedSessions: 0,
        ...(newTaskDue ? { dueDate: newTaskDue } : {}),
        ...(newTaskCalendar !== DEFAULT_CALENDAR_ID ? { calendarId: newTaskCalendar } : {}),
      };
      setTasks([...tasks, task]);
      closeDialog();
    }
  };

  const startTomato = (taskId: string) => {
    const tomato = useTomatoStore.getState();
    // 若已有番茄钟在运行或暂停，则直接聚焦到番茄钟页面，禁止开启新实例
    if (tomato.isRunning || tomato.isPaused) {
      window.focus();
      navigate('/tomato');
      return;
    }
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;

    let nextTask = task;
    // 如果任务是待办状态，改为进行中，并记录开始时间
    if (task.status === 'pending') {
      const updatedTasks = tasks.map(t =>
        t.id === taskId
          ? {
              ...t,
              status: 'in_progress' as const,
              startedAt: t.startedAt || new Date().toISOString(),
            }
          : t
      );
      localStorage.setItem('tasks', JSON.stringify(updatedTasks));
      setTasks(updatedTasks);
      nextTask = updatedTasks.find(t => t.id === taskId) || task;
    }

    // 清掉上次结束后残留的 00:00 / 总结状态，否则新任务进番茄钟页会像空白/卡住
    tomato.reset();
    tomato.setCurrentTask(nextTask);
    // HashRouter 必须走 #/tomato?...，用 location.href='/tomato' 会落到首页
    navigate({ pathname: '/tomato', search: `?taskId=${encodeURIComponent(taskId)}` });
  };

  const viewTaskDetail = (task: Task) => {
    setSelectedTask(task);
    setShowDetailDialog(true);
  };

  // Sprint 面板的改动：以 localStorage 里的最新任务为准合并（详情面板的 AI 总结也直接写在那里），再同步页面状态
  const updateTaskSprint = (id: string, patch: Pick<Partial<SprintTask>, 'sprintStartedAt' | 'sprintCount' | 'sprintNotes'>) => {
    const latest = parseStoredList<Task>(localStorage.getItem('tasks')) ?? tasks;
    const next = latest.map((t) => (t.id === id ? { ...t, ...patch } : t));
    setTasks(next);
    const updated = next.find((t) => t.id === id);
    if (updated) setSelectedTask(updated);
  };

  const closeDetailDialog = () => {
    setShowDetailDialog(false);
    setSelectedTask(null);
  };

  // 搜索结果点进来：#/tasks?open=<id> 直接打开该任务的详情（往日已完成、列表里不显示的也可以）
  const [searchParams, setSearchParams] = useSearchParams();
  const openId = searchParams.get('open');
  useEffect(() => {
    if (!openId) return;
    const latest = parseStoredList<Task>(localStorage.getItem('tasks')) ?? tasks;
    const target = latest.find((t) => t.id === openId);
    if (target) {
      setTasks(latest);
      viewTaskDetail(target);
    }
    setSearchParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 只响应 open 参数变化
  }, [openId]);

  const formatDuration = (minutes: number): string => {
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    const days = Math.floor(hours / 24);
    const remainingHours = hours % 24;
    
    if (days > 0) {
      return `${days}天 ${remainingHours}小时 ${mins}分钟`;
    } else if (hours > 0) {
      return `${hours}小时 ${mins}分钟`;
    } else {
      return `${mins}分钟`;
    }
  };

  const handleTypeChange = (value: string) => {
    if (value === 'custom') {
      setIsCustomType(true);
      setNewTaskType('');
    } else {
      setIsCustomType(false);
      setNewTaskType(value);
      setCustomTypeInput('');
    }
  };

  const handleEditTypeChange = (value: string) => {
    if (value === 'custom') {
      setEditIsCustomType(true);
      setEditType('');
    } else {
      setEditIsCustomType(false);
      setEditType(value);
      setEditCustomTypeInput('');
    }
  };

  const openEditDialog = (task: Task) => {
    setEditTask(task);
    setEditTitle(task.title);
    setEditPriority(task.priority);
    setEditType(task.type);
    setEditIsCustomType(false);
    setEditCustomTypeInput('');
    setEditDue(task.dueDate || '');
    setEditCalendar(task.calendarId || DEFAULT_CALENDAR_ID);
    setEditError('');
    setShowEditDialog(true);
  };

  const closeEditDialog = () => {
    // 若有变更未保存可加确认，这里简单关闭
    setShowEditDialog(false);
    setEditTask(null);
    setEditTitle('');
    setEditPriority('medium');
    setEditType(getDefaultTaskType());
    setEditIsCustomType(false);
    setEditCustomTypeInput('');
    setEditError('');
  };

  const submitEdit = () => {
    const title = editTitle.trim();
    if (!title) {
      setEditError('标题不能为空');
      return;
    }
    if (title.length > 100) {
      setEditError('标题长度不能超过 100 字');
      return;
    }
    const finalType = editIsCustomType ? editCustomTypeInput.trim() : editType;
    if (!finalType) {
      setEditError('任务类型不能为空');
      return;
    }
    if (editIsCustomType && finalType.length > 30) {
      setEditError('自定义类型长度不能超过 30 字');
      return;
    }
    if (!editTask) return;

    setTasks(tasks.map(t => {
      if (t.id !== editTask.id) return t;
      return {
        ...t,
        title,
        priority: editPriority,
        type: finalType,
        dueDate: editDue || undefined,
        calendarId: editCalendar !== DEFAULT_CALENDAR_ID ? editCalendar : undefined,
      };
    }));
    closeEditDialog();
  };

  const updateTaskStatus = (id: string, status: Task['status']) => {
    // 任务从未完成变为已完成 → 奖励一小包猫粮（同一任务只奖励一次）
    if (status === 'completed' && tasks.some((t) => t.id === id && t.status !== 'completed')) {
      rewardForTask(id);
    }
    setTasks(tasks.map(task => {
      if (task.id === id) {
        const updatedTask = { ...task, status };
        // 如果任务标记为完成，记录完成时间
        if (status === 'completed' && !task.completedAt) {
          updatedTask.completedAt = new Date().toISOString();
        }
        // 如果任务从完成改为其他状态，清除完成时间
        if (status !== 'completed' && task.completedAt) {
          updatedTask.completedAt = undefined;
        }
        return updatedTask;
      }
      return task;
    }));
  };

  const deleteTask = (id: string) => {
    const task = tasks.find(t => t.id === id);
    if (task && confirmDialog(`确定要删除任务「${task.title}」吗？\n\n此操作不可恢复。`)) {
      setTasks(tasks.filter(task => task.id !== id));
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'completed': return 'var(--tm-success)';
      case 'in_progress': return 'var(--tm-info)';
      case 'pending': return 'var(--tm-muted)';
      default: return 'var(--tm-muted)';
    }
  };

  const getPriorityColor = (priority: string) => {
    switch (priority) {
      case 'high': return 'var(--tm-danger)';
      case 'medium': return 'var(--tm-warning)';
      case 'low': return 'var(--tm-success)';
      default: return 'var(--tm-muted)';
    }
  };

  const renderDueBadge = (task: Task) => {
    const overdue = isOverdue(task, today);
    return (
      <span
        title={`计划日期：${task.dueDate}`}
        style={{
          padding: '2px 8px',
          borderRadius: 'var(--tm-r-lg)',
          fontSize: '12px',
          backgroundColor: overdue ? 'var(--tm-danger-soft)' : 'var(--tm-accent-soft)',
          color: overdue ? 'var(--tm-danger-strong)' : 'var(--tm-accent)',
        }}
      >
        📅 {formatDueLabel(task.dueDate!, today)}{overdue ? ' · 已过期' : ''}
      </span>
    );
  };

  const renderUpcomingHeader = () => (
    <div
      role="button"
      onClick={() => setShowUpcoming((v) => !v)}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        margin: '12px 0',
        padding: '8px 12px',
        border: '1px dashed var(--tm-accent-border)',
        borderRadius: 'var(--tm-r-md)',
        background: 'var(--tm-accent-soft)',
        color: 'var(--tm-accent)',
        fontSize: '13px',
        cursor: 'pointer',
      }}
    >
      <span>{showUpcoming ? '▾' : '▸'} 📆 以后的任务（{upcomingTasks.length}）</span>
      <span style={{ color: 'var(--tm-muted)', flex: 1 }}>到计划那天会自动回到上面的列表</span>
      <a href="#/calendar" onClick={(e) => e.stopPropagation()} style={{ color: 'var(--tm-accent)' }}>
        在日历中查看 →
      </a>
    </div>
  );

  return (
    <div style={{ 
      minHeight: '100vh', 
      backgroundColor: 'var(--tm-bg)',
      padding: '20px'
    }}>
      {/* Header */}
      <header style={{
        backgroundColor: 'var(--tm-surface)',
        boxShadow: 'var(--tm-shadow-sm)',
        borderBottom: '1px solid var(--tm-border)',
        padding: '16px 0',
        marginBottom: '32px'
      }}>
        <div style={{ maxWidth: '80rem', margin: '0 auto', padding: '0 16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h1 style={{ fontSize: '24px', fontWeight: 'bold', color: 'var(--tm-primary)' }}>
              时间管理小精灵
            </h1>
            <nav style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
              <a href="#/tasks" style={{ color: 'var(--tm-primary)', fontWeight: '500', textDecoration: 'none' }}>任务列表</a>
              <a href="#/tomato" style={{ color: 'var(--tm-muted)', textDecoration: 'none' }}>番茄钟</a>
              <a href="#/calendar" style={{ color: 'var(--tm-muted)', textDecoration: 'none' }}>日历</a>
              <a href="#/statistics" style={{ color: 'var(--tm-muted)', textDecoration: 'none' }}>统计</a>
              <a href="#/vtime" style={{ color: 'var(--tm-muted)', textDecoration: 'none' }}>vtime</a>
              {window.figuresAPI && (
                <a href="#/figures" style={{ color: 'var(--tm-muted)', textDecoration: 'none' }}>角色</a>
              )}
              <a href="#" onClick={(e) => { e.preventDefault(); openDailyPlanner(); }} style={{ color: 'var(--tm-muted)', textDecoration: 'none' }}>📅 规划今天</a>
              <a href="#" onClick={(e) => { e.preventDefault(); openTaskSearch(); }} style={{ color: 'var(--tm-muted)', textDecoration: 'none' }}>🔍 搜索</a>
              <UiThemeSwitcher />
            </nav>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main style={{ maxWidth: '80rem', margin: '0 auto', padding: '0 16px' }}>
        <div style={{
          backgroundColor: 'var(--tm-surface)',
          borderRadius: 'var(--tm-r-md)',
          boxShadow: 'var(--tm-shadow-sm)',
          padding: '24px'
        }}>
          <h2 style={{ fontSize: '18px', fontWeight: '600', color: 'var(--tm-text)', marginBottom: '16px' }}>
            任务列表
          </h2>

          {/* Add Task Button */}
          <div style={{ marginBottom: '24px', display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
            <button
              onClick={openDialog}
              style={{
                padding: '10px 20px',
                backgroundColor: 'var(--tm-primary)',
                color: 'var(--tm-on-color)',
                border: 'none',
                borderRadius: 'var(--tm-r-md)',
                fontSize: '14px',
                fontWeight: '500',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}
            >
              <span style={{ fontSize: '18px' }}>+</span>
              添加任务
            </button>
            <button
              onClick={() => setShowTypeManager(true)}
              style={{
                padding: '10px 16px',
                backgroundColor: 'var(--tm-surface)',
                color: 'var(--tm-text)',
                border: '1px solid var(--tm-border-strong)',
                borderRadius: 'var(--tm-r-md)',
                fontSize: '14px',
                cursor: 'pointer'
              }}
            >
              🏷️ 任务类型
            </button>
          </div>

          {/* Task List */}
          <div>
            {tasks.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '32px', color: 'var(--tm-muted)' }}>
                还没有任务，创建一个开始吧！
              </div>
            ) : (
              listedTasks.map((task, index) => (
                <React.Fragment key={task.id}>
                {index === currentTasks.length && renderUpcomingHeader()}
                <div
                  style={{
                    border: '1px solid var(--tm-border)',
                    borderRadius: 'var(--tm-r-md)',
                    marginBottom: '12px',
                    backgroundColor: 'var(--tm-bg)',
                    padding: '12px'
                  }}
                >
                  {/* 第一行：任务基本信息 */}
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: '8px'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: 1 }}>
                      <input
                        type="checkbox"
                        checked={task.status === 'completed'}
                        onChange={(e) => updateTaskStatus(task.id, e.target.checked ? 'completed' : 'pending')}
                        style={{ width: '16px', height: '16px' }}
                      />
                      <span style={{
                        textDecoration: task.status === 'completed' ? 'line-through' : 'none',
                        color: task.status === 'completed' ? 'var(--tm-muted)' : 'var(--tm-text)',
                        fontSize: '14px',
                        fontWeight: '500'
                      }}>
                        {task.title}
                      </span>
                      <span style={{
                        padding: '2px 8px',
                        borderRadius: 'var(--tm-r-lg)',
                        fontSize: '12px',
                        fontWeight: '500',
                        backgroundColor: `color-mix(in srgb, ${getStatusColor(task.status)} 13%, transparent)`,
                        color: getStatusColor(task.status)
                      }}>
                        {task.status === 'completed' ? '已完成' : task.status === 'in_progress' ? '进行中' : '待办'}
                      </span>
                      <span style={{
                        padding: '2px 8px',
                        borderRadius: 'var(--tm-r-lg)',
                        fontSize: '12px',
                        fontWeight: '500',
                        backgroundColor: `color-mix(in srgb, ${getPriorityColor(task.priority)} 13%, transparent)`,
                        color: getPriorityColor(task.priority)
                      }}>
                        {task.priority === 'high' ? '高' : task.priority === 'medium' ? '中' : '低'}优先级
                      </span>
                      <span style={{ fontSize: '12px', color: 'var(--tm-muted)' }}>
                        {task.type}
                      </span>
                      {task.dueDate && renderDueBadge(task)}
                    </div>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <select
                        value={task.status}
                        onChange={(e) => updateTaskStatus(task.id, e.target.value as Task['status'])}
                        style={{
                          padding: '4px 8px',
                          border: '1px solid var(--tm-border-strong)',
                          borderRadius: 'var(--tm-r-sm)',
                          fontSize: '12px'
                        }}
                      >
                        <option value="pending">待办</option>
                        <option value="in_progress">进行中</option>
                        <option value="completed">已完成</option>
                      </select>
                      <button
                        onClick={() => openEditDialog(task)}
                        style={{
                          padding: '4px 8px',
                          backgroundColor: 'var(--tm-text-2)',
                          color: 'var(--tm-on-color)',
                          border: 'none',
                          borderRadius: 'var(--tm-r-sm)',
                          fontSize: '12px',
                          cursor: 'pointer'
                        }}
                      >
                        编辑
                      </button>
                      <button
                        onClick={() => deleteTask(task.id)}
                        style={{
                          padding: '4px 8px',
                          backgroundColor: 'var(--tm-danger)',
                          color: 'var(--tm-on-color)',
                          border: 'none',
                          borderRadius: 'var(--tm-r-sm)',
                          fontSize: '12px',
                          cursor: 'pointer'
                        }}
                      >
                        删除
                      </button>
                    </div>
                  </div>

                  {/* 第二行：执行时长和操作按钮 */}
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingLeft: '28px'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '16px', fontSize: '12px', color: 'var(--tm-muted)' }}>
                      {task.status !== 'pending' && (
                        <>
                          <span>
                            🍅 {task.completedSessions || 0} 个番茄钟
                          </span>
                          <span>
                            ⏱️ 总时长: {formatDuration(task.totalDuration || 0)}
                          </span>
                          <span title="当前 Sprint 的用时，启动新 Sprint 时归零">
                            🏃 Sprint {sprintNumber(task)}: {formatDuration(currentSprintStats(task).totalMinutes)}
                          </span>
                          {task.summaries && task.summaries.length > 0 && (
                            <span>
                              📝 {task.summaries.length} 条总结
                            </span>
                          )}
                        </>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      {task.status !== 'completed' && (
                        <button
                          onClick={() => startTomato(task.id)}
                          style={{
                            padding: '4px 12px',
                            backgroundColor: task.status === 'in_progress' ? 'var(--tm-success)' : 'var(--tm-primary)',
                            color: 'var(--tm-on-color)',
                            border: 'none',
                            borderRadius: 'var(--tm-r-sm)',
                            fontSize: '12px',
                            cursor: 'pointer',
                            fontWeight: '500'
                          }}
                        >
                          {task.status === 'in_progress' ? '🍅 继续' : '🍅 开始番茄钟'}
                        </button>
                      )}
                      {task.summaries && task.summaries.length > 0 && (
                        <button
                          onClick={() => viewTaskDetail(task)}
                          style={{
                            padding: '4px 12px',
                            backgroundColor: 'var(--tm-surface-alt)',
                            color: 'var(--tm-text-2)',
                            border: '1px solid var(--tm-border-strong)',
                            borderRadius: 'var(--tm-r-sm)',
                            fontSize: '12px',
                            cursor: 'pointer'
                          }}
                        >
                          查看详情
                        </button>
                      )}
                    </div>
                  </div>
                </div>
                </React.Fragment>
              ))
            )}
            {!showUpcoming && upcomingTasks.length > 0 && renderUpcomingHeader()}
          </div>
        </div>
      </main>

      {showTypeManager && (
        <TaskTypeManager
          taskTypesInUse={tasks.map(t => t.type)}
          onRename={(from, to) => setTasks(prev => prev.map(t => (t.type === from ? { ...t, type: to } : t)))}
          onClose={() => setShowTypeManager(false)}
        />
      )}

      {/* Task Creation Dialog */}
      {showDialog && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'var(--tm-overlay)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 2000
          }}
          onClick={closeDialog}
        >
          <div
            style={{
              backgroundColor: 'var(--tm-surface)',
              borderRadius: 'var(--tm-r-lg)',
              padding: '24px',
              width: '90%',
              maxWidth: '500px',
              boxShadow: 'var(--tm-shadow-lg)',
              zIndex: 2001
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ fontSize: '20px', fontWeight: '600', color: 'var(--tm-text)', marginBottom: '20px' }}>
              创建新任务
            </h3>

            {/* Task Title */}
            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '14px', fontWeight: '500', color: 'var(--tm-text-2)', marginBottom: '8px' }}>
                任务标题 <span style={{ color: 'var(--tm-danger)' }}>*</span>
              </label>
              <input
                type="text"
                value={newTask}
                onChange={(e) => setNewTask(e.target.value)}
                placeholder="请输入任务标题..."
                autoFocus
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  border: '1px solid var(--tm-border-strong)',
                  borderRadius: 'var(--tm-r-md)',
                  fontSize: '14px',
                  boxSizing: 'border-box'
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.key === 'Process') return;
                  if (e.key === 'Enter') addTask();
                }}
              />
            </div>

            {/* Priority */}
            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '14px', fontWeight: '500', color: 'var(--tm-text-2)', marginBottom: '8px' }}>
                优先级
              </label>
              <select
                value={newTaskPriority}
                onChange={(e) => setNewTaskPriority(e.target.value as Task['priority'])}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  border: '1px solid var(--tm-border-strong)',
                  borderRadius: 'var(--tm-r-md)',
                  fontSize: '14px',
                  boxSizing: 'border-box',
                  cursor: 'pointer'
                }}
              >
                <option value="low">低优先级</option>
                <option value="medium">中优先级</option>
                <option value="high">高优先级</option>
              </select>
            </div>

            {/* Task Type */}
            <div style={{ marginBottom: '24px' }}>
              <label style={{ display: 'block', fontSize: '14px', fontWeight: '500', color: 'var(--tm-text-2)', marginBottom: '8px' }}>
                任务类型
              </label>
              <select
                value={isCustomType ? 'custom' : newTaskType}
                onChange={(e) => handleTypeChange(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  border: '1px solid var(--tm-border-strong)',
                  borderRadius: 'var(--tm-r-md)',
                  fontSize: '14px',
                  boxSizing: 'border-box',
                  cursor: 'pointer'
                }}
              >
                <TaskTypeOptions current={newTaskType} />
              </select>
              
              {isCustomType && (
                <input
                  type="text"
                  value={customTypeInput}
                  onChange={(e) => setCustomTypeInput(e.target.value)}
                  placeholder="请输入自定义类型..."
                  autoFocus
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    border: '1px solid var(--tm-border-strong)',
                    borderRadius: 'var(--tm-r-md)',
                    fontSize: '14px',
                    boxSizing: 'border-box',
                    marginTop: '8px'
                  }}
                />
              )}
            </div>

            {/* 计划日期 */}
            <div style={{ marginBottom: '24px', marginTop: '-8px' }}>
              <label style={{ display: 'block', fontSize: '14px', fontWeight: '500', color: 'var(--tm-text-2)', marginBottom: '8px' }}>
                计划日期
              </label>
              <DueDatePicker value={newTaskDue} onChange={setNewTaskDue} />
            </div>

            {/* 放进哪个日历 */}
            <div style={{ marginBottom: '24px', marginTop: '-8px' }}>
              <label style={{ display: 'block', fontSize: '14px', fontWeight: '500', color: 'var(--tm-text-2)', marginBottom: '8px' }}>
                日历
              </label>
              <CalendarSelect value={newTaskCalendar} onChange={setNewTaskCalendar} />
            </div>

            {/* Buttons */}
            <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
              <button
                onClick={closeDialog}
                style={{
                  padding: '10px 20px',
                  backgroundColor: 'var(--tm-surface-alt)',
                  color: 'var(--tm-text-2)',
                  border: 'none',
                  borderRadius: 'var(--tm-r-md)',
                  fontSize: '14px',
                  fontWeight: '500',
                  cursor: 'pointer'
                }}
              >
                取消
              </button>
              <button
                onClick={addTask}
                disabled={!newTask.trim()}
                style={{
                  padding: '10px 20px',
                  backgroundColor: newTask.trim() ? 'var(--tm-primary)' : 'var(--tm-border-strong)',
                  color: 'var(--tm-on-color)',
                  border: 'none',
                  borderRadius: 'var(--tm-r-md)',
                  fontSize: '14px',
                  fontWeight: '500',
                  cursor: newTask.trim() ? 'pointer' : 'not-allowed'
                }}
              >
                确认创建
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Task Detail Dialog */}
      {showDetailDialog && selectedTask && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'var(--tm-overlay)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 2000
          }}
          onClick={closeDetailDialog}
        >
          <div
            style={{
              backgroundColor: 'var(--tm-surface)',
              borderRadius: 'var(--tm-r-lg)',
              padding: '24px',
              width: '90%',
              maxWidth: '700px',
              maxHeight: '80vh',
              overflow: 'auto',
              boxShadow: 'var(--tm-shadow-lg)',
              zIndex: 2001
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', marginBottom: '20px' }}>
              <div>
                <h3 style={{ fontSize: '20px', fontWeight: '600', color: 'var(--tm-text)', marginBottom: '8px' }}>
                  {selectedTask.title}
                </h3>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <span style={{
                    padding: '2px 8px',
                    borderRadius: 'var(--tm-r-lg)',
                    fontSize: '12px',
                    fontWeight: '500',
                    backgroundColor: `color-mix(in srgb, ${getStatusColor(selectedTask.status)} 13%, transparent)`,
                    color: getStatusColor(selectedTask.status)
                  }}>
                    {selectedTask.status === 'completed' ? '已完成' : selectedTask.status === 'in_progress' ? '进行中' : '待办'}
                  </span>
                  <span style={{
                    padding: '2px 8px',
                    borderRadius: 'var(--tm-r-lg)',
                    fontSize: '12px',
                    fontWeight: '500',
                    backgroundColor: `color-mix(in srgb, ${getPriorityColor(selectedTask.priority)} 13%, transparent)`,
                    color: getPriorityColor(selectedTask.priority)
                  }}>
                    {selectedTask.priority === 'high' ? '高' : selectedTask.priority === 'medium' ? '中' : '低'}优先级
                  </span>
                  <span style={{ fontSize: '12px', color: 'var(--tm-muted)' }}>
                    {selectedTask.type}
                  </span>
                </div>
              </div>
              <button
                onClick={closeDetailDialog}
                style={{
                  padding: '4px 8px',
                  backgroundColor: 'var(--tm-surface-alt)',
                  color: 'var(--tm-text-2)',
                  border: 'none',
                  borderRadius: 'var(--tm-r-sm)',
                  fontSize: '18px',
                  cursor: 'pointer',
                  lineHeight: 1
                }}
              >
                ×
              </button>
            </div>

            {/* 统计信息 */}
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 1fr)',
              gap: '12px',
              marginBottom: '24px',
              padding: '16px',
              backgroundColor: 'var(--tm-bg)',
              borderRadius: 'var(--tm-r-md)'
            }}>
              <div>
                <div style={{ fontSize: '12px', color: 'var(--tm-muted)', marginBottom: '4px' }}>完成番茄钟</div>
                <div style={{ fontSize: '20px', fontWeight: '600', color: 'var(--tm-text)' }}>
                  {selectedTask.completedSessions || 0}
                </div>
              </div>
              <div>
                <div style={{ fontSize: '12px', color: 'var(--tm-muted)', marginBottom: '4px' }}>总时长</div>
                <div style={{ fontSize: '20px', fontWeight: '600', color: 'var(--tm-text)' }}>
                  {formatDuration(selectedTask.totalDuration || 0)}
                </div>
              </div>
              <div>
                <div style={{ fontSize: '12px', color: 'var(--tm-muted)', marginBottom: '4px' }}>总结记录</div>
                <div style={{ fontSize: '20px', fontWeight: '600', color: 'var(--tm-text)' }}>
                  {selectedTask.summaries?.length || 0}
                </div>
              </div>
            </div>

            {/* 按天用时 + AI 工作笔记总结；key 跟随任务，切换任务时重置 */}
            <SprintPanel
              key={`sprint-${selectedTask.id}`}
              task={selectedTask}
              onUpdate={(patch) => updateTaskSprint(selectedTask.id, patch)}
            />
            <TaskSummaryPanel key={selectedTask.id} task={selectedTask} />

            {/* 总结记录列表 */}
            <div>
              <h4 style={{ fontSize: '16px', fontWeight: '600', color: 'var(--tm-text)', marginBottom: '12px' }}>
                工作总结记录
              </h4>
              {selectedTask.summaries && selectedTask.summaries.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {[...selectedTask.summaries]
                    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
                    .map((summary) => (
                      <div
                        key={summary.id}
                        style={{
                          padding: '12px',
                          backgroundColor: summary.completed ? 'var(--tm-success-soft)' : 'var(--tm-warning-soft)',
                          border: `1px solid ${summary.completed ? 'var(--tm-success-border)' : 'var(--tm-warning-border)'}`,
                          borderRadius: 'var(--tm-r-md)'
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', marginBottom: '8px' }}>
                          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                            <span style={{ fontSize: '12px', color: 'var(--tm-muted)' }}>
                              {new Date(summary.timestamp).toLocaleString('zh-CN', {
                                year: 'numeric',
                                month: '2-digit',
                                day: '2-digit',
                                hour: '2-digit',
                                minute: '2-digit'
                              })}
                            </span>
                            <span style={{
                              padding: '2px 6px',
                              borderRadius: 'var(--tm-r-sm)',
                              fontSize: '11px',
                              fontWeight: '500',
                              backgroundColor: summary.completed ? 'var(--tm-success)' : 'var(--tm-warning)',
                              color: 'var(--tm-on-color)'
                            }}>
                              {summary.completed ? '✓ 完成' : '中断'}
                            </span>
                            <span style={{ fontSize: '12px', color: 'var(--tm-muted)' }}>
                              {summary.duration} 分钟
                            </span>
                          </div>
                        </div>
                        <div style={{ fontSize: '14px', color: 'var(--tm-text-2)', lineHeight: '1.5' }}>
                          {summary.summary}
                        </div>
                      </div>
                    ))}
                </div>
              ) : (
                <div style={{ textAlign: 'center', padding: '32px', color: 'var(--tm-muted)', fontSize: '14px' }}>
                  还没有工作总结记录
                </div>
              )}
            </div>

            {/* 关闭按钮 */}
            <div style={{ marginTop: '24px', display: 'flex', justifyContent: 'flex-end' }}>
              <button
                onClick={closeDetailDialog}
                style={{
                  padding: '10px 20px',
                  backgroundColor: 'var(--tm-primary)',
                  color: 'var(--tm-on-color)',
                  border: 'none',
                  borderRadius: 'var(--tm-r-md)',
                  fontSize: '14px',
                  fontWeight: '500',
                  cursor: 'pointer'
                }}
              >
                关闭
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Task Edit Dialog */}
      {showEditDialog && editTask && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'var(--tm-overlay)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 2000
          }}
          onClick={closeEditDialog}
        >
          <div
            style={{
              backgroundColor: 'var(--tm-surface)',
              borderRadius: 'var(--tm-r-lg)',
              padding: '24px',
              width: '90%',
              maxWidth: '500px',
              boxShadow: 'var(--tm-shadow-lg)',
              zIndex: 2001
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ fontSize: '20px', fontWeight: '600', color: 'var(--tm-text)', marginBottom: '20px' }}>
              编辑任务
            </h3>

            {/* Title */}
            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '14px', fontWeight: '500', color: 'var(--tm-text-2)', marginBottom: '8px' }}>
                任务标题 <span style={{ color: 'var(--tm-danger)' }}>*</span>
              </label>
              <input
                type="text"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                placeholder="请输入任务标题..."
                autoFocus
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  border: '1px solid var(--tm-border-strong)',
                  borderRadius: 'var(--tm-r-md)',
                  fontSize: '14px',
                  boxSizing: 'border-box'
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.key === 'Process') return;
                  if (e.key === 'Enter') submitEdit();
                  if (e.key === 'Escape') closeEditDialog();
                }}
              />
            </div>

            {/* Priority */}
            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '14px', fontWeight: '500', color: 'var(--tm-text-2)', marginBottom: '8px' }}>
                优先级
              </label>
              <select
                value={editPriority}
                onChange={(e) => setEditPriority(e.target.value as Task['priority'])}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  border: '1px solid var(--tm-border-strong)',
                  borderRadius: 'var(--tm-r-md)',
                  fontSize: '14px',
                  boxSizing: 'border-box',
                  cursor: 'pointer'
                }}
              >
                <option value="low">低优先级</option>
                <option value="medium">中优先级</option>
                <option value="high">高优先级</option>
              </select>
            </div>

            {/* Type */}
            <div style={{ marginBottom: '8px' }}>
              <label style={{ display: 'block', fontSize: '14px', fontWeight: '500', color: 'var(--tm-text-2)', marginBottom: '8px' }}>
                任务类型
              </label>
              <select
                value={editIsCustomType ? 'custom' : editType}
                onChange={(e) => handleEditTypeChange(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  border: '1px solid var(--tm-border-strong)',
                  borderRadius: 'var(--tm-r-md)',
                  fontSize: '14px',
                  boxSizing: 'border-box',
                  cursor: 'pointer'
                }}
              >
                <TaskTypeOptions current={editType} />
              </select>
              {editIsCustomType && (
                <input
                  type="text"
                  value={editCustomTypeInput}
                  onChange={(e) => setEditCustomTypeInput(e.target.value)}
                  placeholder="请输入自定义类型..."
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    border: '1px solid var(--tm-border-strong)',
                    borderRadius: 'var(--tm-r-md)',
                    fontSize: '14px',
                    boxSizing: 'border-box',
                    marginTop: '8px'
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') submitEdit();
                    if (e.key === 'Escape') closeEditDialog();
                  }}
                />
              )}
            </div>

            {/* 计划日期 */}
            <div style={{ margin: '16px 0' }}>
              <label style={{ display: 'block', fontSize: '14px', fontWeight: '500', color: 'var(--tm-text-2)', marginBottom: '8px' }}>
                计划日期
              </label>
              <DueDatePicker value={editDue} onChange={setEditDue} />
            </div>

            {/* 放进哪个日历 */}
            <div style={{ margin: '16px 0' }}>
              <label style={{ display: 'block', fontSize: '14px', fontWeight: '500', color: 'var(--tm-text-2)', marginBottom: '8px' }}>
                日历
              </label>
              <CalendarSelect value={editCalendar} onChange={setEditCalendar} />
            </div>

            {editError && (
              <div style={{ color: 'var(--tm-danger)', fontSize: '12px', marginBottom: '12px' }}>{editError}</div>
            )}

            {/* Buttons */}
            <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
              <button
                onClick={closeEditDialog}
                style={{
                  padding: '10px 20px',
                  backgroundColor: 'var(--tm-surface-alt)',
                  color: 'var(--tm-text-2)',
                  border: 'none',
                  borderRadius: 'var(--tm-r-md)',
                  fontSize: '14px',
                  fontWeight: '500',
                  cursor: 'pointer'
                }}
              >
                取消
              </button>
              <button
                onClick={submitEdit}
                style={{
                  padding: '10px 20px',
                  backgroundColor: 'var(--tm-primary)',
                  color: 'var(--tm-on-color)',
                  border: 'none',
                  borderRadius: 'var(--tm-r-md)',
                  fontSize: '14px',
                  fontWeight: '500',
                  cursor: 'pointer'
                }}
              >
                保存
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 浮动番茄钟窗口 */}
      {isRunning && <FloatingTomatoTimer />}
    </div>
  );
};

export default SimpleTasksPage;
