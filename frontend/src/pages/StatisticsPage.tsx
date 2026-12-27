import React, { useState, useEffect } from 'react';
import { useTomatoStore } from '../core/store/tomatoStore';
import FloatingTomatoTimer from '../components/FloatingTomatoTimer';
import { readStoredList } from '../core/services/storedList';
import { openDailyPlanner } from '../core/dailyPlan';
import { openTaskSearch } from '../core/taskSearch';

import UiThemeSwitcher from '../components/UiThemeSwitcher';
interface TaskStats {
  total: number;
  completed: number;
  inProgress: number;
  pending: number;
  completionRate: number;
}

interface TomatoStats {
  totalSessions: number;
  totalMinutes: number;
  todaySessions: number;
  weekSessions: number;
  averagePerDay: number;
}

interface PriorityStats {
  high: number;
  medium: number;
  low: number;
}

interface TaskDetailStats {
  name: string;
  status: string;
  sessions: number;
  duration: number;
  summaries: number;
  type: string;
}

interface TypeStats {
  type: string;
  count: number;
  completed: number;
  sessions: number;
  duration: number;
  avgDuration: number;
}

interface TaskSummary {
  id: string | number;
  timestamp: string;
  completed?: boolean;
  duration?: number;
  summary?: string;
}

interface StoredTask {
  title?: string;
  status?: string;
  priority?: string;
  type?: string;
  completedAt: string;
  completedSessions?: number;
  totalDuration?: number;
  summaries?: TaskSummary[];
}

interface StoredSession {
  startTime?: string;
  duration?: number;
}

interface TypeAccumulator {
  count: number;
  completed: number;
  sessions: number;
  duration: number;
}

// StatCard / ProgressBar 放在组件外：定义在组件内部时每次渲染都是新组件类型，
// React 会把整块卡片卸载再重建（进度条动画也随之重播）。
const StatCard: React.FC<{
  title: string;
  value: string | number;
  subtitle?: string;
  color: string;
  icon: string;
}> = ({ title, value, subtitle, color, icon }) => (
  <div style={{
    backgroundColor: 'var(--tm-surface)',
    borderRadius: 'var(--tm-r-lg)',
    padding: '24px',
    boxShadow: 'var(--tm-shadow-md)',
    borderLeft: `4px solid ${color}`
  }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: '14px', color: 'var(--tm-muted)', marginBottom: '8px' }}>
          {title}
        </div>
        <div style={{ fontSize: '32px', fontWeight: 'bold', color: 'var(--tm-text)', marginBottom: '4px' }}>
          {value}
        </div>
        {subtitle && (
          <div style={{ fontSize: '12px', color: 'var(--tm-faint)' }}>
            {subtitle}
          </div>
        )}
      </div>
      <div style={{ fontSize: '32px' }}>{icon}</div>
    </div>
  </div>
);

const ProgressBar: React.FC<{
  label: string;
  value: number;
  max: number;
  color: string;
}> = ({ label, value, max, color }) => {
  const percentage = max > 0 ? (value / max) * 100 : 0;

  return (
    <div style={{ marginBottom: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
        <span style={{ fontSize: '14px', color: 'var(--tm-text-2)' }}>{label}</span>
        <span style={{ fontSize: '14px', fontWeight: '600', color: 'var(--tm-text)' }}>
          {value} / {max}
        </span>
      </div>
      <div style={{
        width: '100%',
        height: '8px',
        backgroundColor: 'var(--tm-border)',
        borderRadius: 'var(--tm-r-sm)',
        overflow: 'hidden'
      }}>
        <div style={{
          width: `${percentage}%`,
          height: '100%',
          backgroundColor: color,
          transition: 'width 0.3s ease'
        }} />
      </div>
    </div>
  );
};

const StatisticsPage: React.FC = () => {
  // 只订阅 isRunning，避免整页随倒计时每秒重绘
  const isRunning = useTomatoStore((s) => s.isRunning);
  
  const [taskStats, setTaskStats] = useState<TaskStats>({
    total: 0,
    completed: 0,
    inProgress: 0,
    pending: 0,
    completionRate: 0
  });

  const [tomatoStats, setTomatoStats] = useState<TomatoStats>({
    totalSessions: 0,
    totalMinutes: 0,
    todaySessions: 0,
    weekSessions: 0,
    averagePerDay: 0
  });

  const [priorityStats, setPriorityStats] = useState<PriorityStats>({
    high: 0,
    medium: 0,
    low: 0
  });

  const [taskDetailStats, setTaskDetailStats] = useState<TaskDetailStats[]>([]);
  const [typeStats, setTypeStats] = useState<TypeStats[]>([]);
  const [selectedPeriod, setSelectedPeriod] = useState<'today' | 'week' | 'month' | 'all'>('week');
  const [sortBy, setSortBy] = useState<'name' | 'duration' | 'sessions'>('duration');
  const [showHistoryDialog, setShowHistoryDialog] = useState(false);
  const [historyTasks, setHistoryTasks] = useState<StoredTask[]>([]);
  const [selectedHistoryTask, setSelectedHistoryTask] = useState<StoredTask | null>(null);

  useEffect(() => {
    loadStatistics();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPeriod]);

  const loadStatistics = () => {
    // 从 localStorage 加载任务数据
    const allTasks = readStoredList<StoredTask>('tasks');

    // 根据选择的时间段过滤任务
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const weekStart = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

    let tasks = allTasks;
    if (selectedPeriod === 'today') {
      // 今天：排除今天之前完成的任务
      tasks = allTasks.filter((t: StoredTask) => {
        if (t.status !== 'completed') return true;
        if (!t.completedAt) return true;
        return new Date(t.completedAt) >= todayStart;
      });
    } else if (selectedPeriod === 'week') {
      // 本周：排除本周之前完成的任务
      tasks = allTasks.filter((t: StoredTask) => {
        if (t.status !== 'completed') return true;
        if (!t.completedAt) return true;
        return new Date(t.completedAt) >= weekStart;
      });
    } else if (selectedPeriod === 'month') {
      // 本月：排除本月之前完成的任务
      tasks = allTasks.filter((t: StoredTask) => {
        if (t.status !== 'completed') return true;
        if (!t.completedAt) return true;
        return new Date(t.completedAt) >= monthStart;
      });
    }
    // 'all' 显示所有任务

    // 计算任务统计
    const completed = tasks.filter((t: StoredTask) => t.status === 'completed').length;
    const inProgress = tasks.filter((t: StoredTask) => t.status === 'in_progress').length;
    const pending = tasks.filter((t: StoredTask) => t.status === 'pending').length;
    const total = tasks.length;
    const completionRate = total > 0 ? (completed / total) * 100 : 0;

    setTaskStats({
      total,
      completed,
      inProgress,
      pending,
      completionRate
    });

    // 计算优先级统计
    const high = tasks.filter((t: StoredTask) => t.priority === 'high').length;
    const medium = tasks.filter((t: StoredTask) => t.priority === 'medium').length;
    const low = tasks.filter((t: StoredTask) => t.priority === 'low').length;

    setPriorityStats({ high, medium, low });

    // 从 localStorage 加载番茄钟数据
    const tomatoSessions = readStoredList<StoredSession>('tomatoSessions');

    const todaySessions = tomatoSessions.filter((s: StoredSession) => 
      new Date(s.startTime || 0) >= todayStart
    ).length;

    const weekSessions = tomatoSessions.filter((s: StoredSession) => 
      new Date(s.startTime || 0) >= weekStart
    ).length;

    const totalMinutes = tomatoSessions.reduce((sum: number, s: StoredSession) => 
      sum + (s.duration || 25), 0
    );

    const averagePerDay = weekSessions > 0 ? weekSessions / 7 : 0;

    setTomatoStats({
      totalSessions: tomatoSessions.length,
      totalMinutes,
      todaySessions,
      weekSessions,
      averagePerDay
    });

    // 计算按任务名称统计
    const taskDetails: TaskDetailStats[] = tasks.map((task: StoredTask) => ({
      name: task.title || '未命名任务',
      status: task.status || 'pending',
      sessions: task.completedSessions || 0,
      duration: task.totalDuration || 0,
      summaries: task.summaries?.length || 0,
      type: task.type || '其他'
    }));
    setTaskDetailStats(taskDetails);

    // 计算按类型统计
    const typeStatsMap: Record<string, TypeAccumulator> = {};
    tasks.forEach((task: StoredTask) => {
      const type = task.type || '其他';
      if (!typeStatsMap[type]) {
        typeStatsMap[type] = { count: 0, completed: 0, sessions: 0, duration: 0 };
      }
      typeStatsMap[type].count++;
      if (task.status === 'completed') typeStatsMap[type].completed++;
      typeStatsMap[type].sessions += task.completedSessions || 0;
      typeStatsMap[type].duration += task.totalDuration || 0;
    });

    const typeStatsArray: TypeStats[] = Object.entries(typeStatsMap).map(([type, stats]) => ({
      type,
      count: stats.count,
      completed: stats.completed,
      sessions: stats.sessions,
      duration: stats.duration,
      avgDuration: stats.count > 0 ? Math.round(stats.duration / stats.count) : 0
    }));
    setTypeStats(typeStatsArray);
  };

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

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'completed': return 'var(--tm-success)';
      case 'in_progress': return 'var(--tm-info)';
      case 'pending': return 'var(--tm-muted)';
      default: return 'var(--tm-muted)';
    }
  };

  const getStatusText = (status: string) => {
    switch (status) {
      case 'completed': return '已完成';
      case 'in_progress': return '进行中';
      case 'pending': return '待办';
      default: return status;
    }
  };

  const sortedTaskDetails = [...taskDetailStats].sort((a, b) => {
    if (sortBy === 'name') return a.name.localeCompare(b.name);
    if (sortBy === 'duration') return b.duration - a.duration;
    if (sortBy === 'sessions') return b.sessions - a.sessions;
    return 0;
  });

  // 加载历史任务（今天之前完成的任务）
  const loadHistoryTasks = () => {
    const allTasks = readStoredList<StoredTask>('tasks');

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    
    const history = allTasks.filter((t: StoredTask) => {
      if (t.status !== 'completed') return false;
      if (!t.completedAt) return false;
      return new Date(t.completedAt) < todayStart;
    }).sort((a: StoredTask, b: StoredTask) => {
      // 按完成时间倒序排列
      return new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime();
    });
    
    setHistoryTasks(history);
    setShowHistoryDialog(true);
  };

  const getPriorityColor = (priority?: string) => {
    switch (priority) {
      case 'high': return 'var(--tm-danger)';
      case 'medium': return 'var(--tm-warning)';
      case 'low': return 'var(--tm-success)';
      default: return 'var(--tm-muted)';
    }
  };

  return (
    <div style={{ minHeight: '100vh', backgroundColor: 'var(--tm-bg)' }}>
      {/* Header */}
      <header style={{
        backgroundColor: 'var(--tm-surface)',
        boxShadow: 'var(--tm-shadow-sm)',
        borderBottom: '1px solid var(--tm-border)'
      }}>
        <div style={{ maxWidth: '80rem', margin: '0 auto', padding: '0 16px' }}>
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            height: '64px'
          }}>
            <h1 style={{ fontSize: '24px', fontWeight: 'bold', color: 'var(--tm-primary)', margin: 0 }}>
              📊 数据统计
            </h1>
            <nav style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
              <a href="#/tasks" style={{ color: 'var(--tm-muted)', textDecoration: 'none' }}>任务列表</a>
              <a href="#/tomato" style={{ color: 'var(--tm-muted)', textDecoration: 'none' }}>番茄钟</a>
              <a href="#/calendar" style={{ color: 'var(--tm-muted)', textDecoration: 'none' }}>日历</a>
              <a href="#/statistics" style={{ color: 'var(--tm-primary)', fontWeight: '500', textDecoration: 'none' }}>统计</a>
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
      <main style={{ maxWidth: '80rem', margin: '0 auto', padding: '32px 16px' }}>
        {/* Period Selector and History Button */}
        <div style={{ marginBottom: '32px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', gap: '8px' }}>
            {(['today', 'week', 'month', 'all'] as const).map(period => (
              <button
                key={period}
                onClick={() => setSelectedPeriod(period)}
                style={{
                  padding: '8px 16px',
                  backgroundColor: selectedPeriod === period ? 'var(--tm-primary)' : 'var(--tm-surface)',
                  color: selectedPeriod === period ? 'var(--tm-on-color)' : 'var(--tm-text-2)',
                  border: '1px solid var(--tm-border)',
                  borderRadius: 'var(--tm-r-md)',
                  fontSize: '14px',
                  fontWeight: '500',
                  cursor: 'pointer'
                }}
              >
                {period === 'today' && '今天'}
                {period === 'week' && '本周'}
                {period === 'month' && '本月'}
                {period === 'all' && '全部'}
              </button>
            ))}
          </div>
          <button
            onClick={loadHistoryTasks}
            style={{
              padding: '8px 16px',
              backgroundColor: 'var(--tm-success)',
              color: 'var(--tm-on-color)',
              border: 'none',
              borderRadius: 'var(--tm-r-md)',
              fontSize: '14px',
              fontWeight: '500',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px'
            }}
          >
            📜 查看历史任务
          </button>
        </div>

        {/* Overview Cards */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))',
          gap: '24px',
          marginBottom: '32px'
        }}>
          <StatCard
            title="总任务数"
            value={taskStats.total}
            subtitle="所有任务"
            color="var(--tm-primary)"
            icon="📋"
          />
          <StatCard
            title="已完成"
            value={taskStats.completed}
            subtitle={`完成率 ${taskStats.completionRate.toFixed(1)}%`}
            color="var(--tm-success)"
            icon="✅"
          />
          <StatCard
            title="番茄钟会话"
            value={tomatoStats.totalSessions}
            subtitle={`共 ${tomatoStats.totalMinutes} 分钟`}
            color="var(--tm-danger)"
            icon="🍅"
          />
          <StatCard
            title="今日专注"
            value={tomatoStats.todaySessions}
            subtitle={`本周 ${tomatoStats.weekSessions} 次`}
            color="var(--tm-warning)"
            icon="🔥"
          />
        </div>

        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(400px, 1fr))',
          gap: '24px'
        }}>
          {/* Task Status Distribution */}
          <div style={{
            backgroundColor: 'var(--tm-surface)',
            borderRadius: 'var(--tm-r-lg)',
            padding: '24px',
            boxShadow: 'var(--tm-shadow-md)'
          }}>
            <h2 style={{ fontSize: '18px', fontWeight: '600', marginBottom: '24px', color: 'var(--tm-text)' }}>
              任务状态分布
            </h2>
            <ProgressBar
              label="已完成"
              value={taskStats.completed}
              max={taskStats.total}
              color="var(--tm-success)"
            />
            <ProgressBar
              label="进行中"
              value={taskStats.inProgress}
              max={taskStats.total}
              color="var(--tm-warning)"
            />
            <ProgressBar
              label="待办"
              value={taskStats.pending}
              max={taskStats.total}
              color="var(--tm-muted)"
            />
          </div>

          {/* Priority Distribution */}
          <div style={{
            backgroundColor: 'var(--tm-surface)',
            borderRadius: 'var(--tm-r-lg)',
            padding: '24px',
            boxShadow: 'var(--tm-shadow-md)'
          }}>
            <h2 style={{ fontSize: '18px', fontWeight: '600', marginBottom: '24px', color: 'var(--tm-text)' }}>
              优先级分布
            </h2>
            <ProgressBar
              label="高优先级"
              value={priorityStats.high}
              max={taskStats.total}
              color="var(--tm-danger)"
            />
            <ProgressBar
              label="中优先级"
              value={priorityStats.medium}
              max={taskStats.total}
              color="var(--tm-warning)"
            />
            <ProgressBar
              label="低优先级"
              value={priorityStats.low}
              max={taskStats.total}
              color="var(--tm-success)"
            />
          </div>

          {/* Tomato Clock Stats */}
          <div style={{
            backgroundColor: 'var(--tm-surface)',
            borderRadius: 'var(--tm-r-lg)',
            padding: '24px',
            boxShadow: 'var(--tm-shadow-md)'
          }}>
            <h2 style={{ fontSize: '18px', fontWeight: '600', marginBottom: '24px', color: 'var(--tm-text)' }}>
              番茄钟统计
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                padding: '12px',
                backgroundColor: 'var(--tm-danger-soft)',
                borderRadius: 'var(--tm-r-md)'
              }}>
                <span style={{ color: 'var(--tm-danger-strong)' }}>总会话数</span>
                <span style={{ fontWeight: '600', color: 'var(--tm-danger-strong)' }}>
                  {tomatoStats.totalSessions} 次
                </span>
              </div>
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                padding: '12px',
                backgroundColor: 'var(--tm-danger-soft)',
                borderRadius: 'var(--tm-r-md)'
              }}>
                <span style={{ color: 'var(--tm-danger-strong)' }}>总专注时长</span>
                <span style={{ fontWeight: '600', color: 'var(--tm-danger-strong)' }}>
                  {Math.floor(tomatoStats.totalMinutes / 60)}h {tomatoStats.totalMinutes % 60}m
                </span>
              </div>
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                padding: '12px',
                backgroundColor: 'var(--tm-danger-soft)',
                borderRadius: 'var(--tm-r-md)'
              }}>
                <span style={{ color: 'var(--tm-danger-strong)' }}>日均会话</span>
                <span style={{ fontWeight: '600', color: 'var(--tm-danger-strong)' }}>
                  {tomatoStats.averagePerDay.toFixed(1)} 次
                </span>
              </div>
            </div>
          </div>

          {/* Productivity Insights */}
          <div style={{
            backgroundColor: 'var(--tm-surface)',
            borderRadius: 'var(--tm-r-lg)',
            padding: '24px',
            boxShadow: 'var(--tm-shadow-md)'
          }}>
            <h2 style={{ fontSize: '18px', fontWeight: '600', marginBottom: '24px', color: 'var(--tm-text)' }}>
              生产力洞察
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{
                padding: '16px',
                backgroundColor: 'var(--tm-info-soft)',
                borderRadius: 'var(--tm-r-md)',
                borderLeft: '4px solid var(--tm-primary)'
              }}>
                <div style={{ fontSize: '14px', color: 'var(--tm-info-strong)', marginBottom: '4px' }}>
                  💡 任务完成率
                </div>
                <div style={{ fontSize: '12px', color: 'var(--tm-info)' }}>
                  {taskStats.completionRate >= 70 
                    ? '很棒！保持这个节奏！' 
                    : taskStats.completionRate >= 40
                    ? '不错，继续努力！'
                    : '加油！一步一个脚印。'}
                </div>
              </div>
              <div style={{
                padding: '16px',
                backgroundColor: 'var(--tm-warning-soft)',
                borderRadius: 'var(--tm-r-md)',
                borderLeft: '4px solid var(--tm-warning)'
              }}>
                <div style={{ fontSize: '14px', color: 'var(--tm-warning-strong)', marginBottom: '4px' }}>
                  🔥 专注时长
                </div>
                <div style={{ fontSize: '12px', color: 'var(--tm-warning)' }}>
                  {tomatoStats.todaySessions >= 4
                    ? '今天专注力爆棚！'
                    : tomatoStats.todaySessions >= 2
                    ? '保持专注，再接再厉！'
                    : '开始你的第一个番茄钟吧！'}
                </div>
              </div>
              <div style={{
                padding: '16px',
                backgroundColor: 'var(--tm-success-soft)',
                borderRadius: 'var(--tm-r-md)',
                borderLeft: '4px solid var(--tm-success)'
              }}>
                <div style={{ fontSize: '14px', color: 'var(--tm-success-strong)', marginBottom: '4px' }}>
                  ✨ 建议
                </div>
                <div style={{ fontSize: '12px', color: 'var(--tm-success)' }}>
                  {taskStats.inProgress > 3
                    ? '专注完成进行中的任务，避免多任务切换'
                    : priorityStats.high > 0
                    ? '优先处理高优先级任务'
                    : '制定清晰的任务计划，提高效率'}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 按任务名称统计表格 */}
        <div style={{
          backgroundColor: 'var(--tm-surface)',
          borderRadius: 'var(--tm-r-lg)',
          padding: '24px',
          boxShadow: 'var(--tm-shadow-md)',
          marginTop: '24px'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
            <h2 style={{ fontSize: '18px', fontWeight: '600', color: 'var(--tm-text)', margin: 0 }}>
              按任务统计
            </h2>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                onClick={() => setSortBy('name')}
                style={{
                  padding: '6px 12px',
                  backgroundColor: sortBy === 'name' ? 'var(--tm-primary)' : 'var(--tm-surface-alt)',
                  color: sortBy === 'name' ? 'var(--tm-on-color)' : 'var(--tm-text-2)',
                  border: 'none',
                  borderRadius: 'var(--tm-r-md)',
                  fontSize: '12px',
                  cursor: 'pointer'
                }}
              >
                按名称
              </button>
              <button
                onClick={() => setSortBy('duration')}
                style={{
                  padding: '6px 12px',
                  backgroundColor: sortBy === 'duration' ? 'var(--tm-primary)' : 'var(--tm-surface-alt)',
                  color: sortBy === 'duration' ? 'var(--tm-on-color)' : 'var(--tm-text-2)',
                  border: 'none',
                  borderRadius: 'var(--tm-r-md)',
                  fontSize: '12px',
                  cursor: 'pointer'
                }}
              >
                按时长
              </button>
              <button
                onClick={() => setSortBy('sessions')}
                style={{
                  padding: '6px 12px',
                  backgroundColor: sortBy === 'sessions' ? 'var(--tm-primary)' : 'var(--tm-surface-alt)',
                  color: sortBy === 'sessions' ? 'var(--tm-on-color)' : 'var(--tm-text-2)',
                  border: 'none',
                  borderRadius: 'var(--tm-r-md)',
                  fontSize: '12px',
                  cursor: 'pointer'
                }}
              >
                按番茄钟数
              </button>
            </div>
          </div>

          {sortedTaskDetails.length > 0 ? (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ backgroundColor: 'var(--tm-bg)', borderBottom: '2px solid var(--tm-border)' }}>
                    <th style={{ padding: '12px', textAlign: 'left', fontSize: '12px', fontWeight: '600', color: 'var(--tm-muted)' }}>任务名称</th>
                    <th style={{ padding: '12px', textAlign: 'center', fontSize: '12px', fontWeight: '600', color: 'var(--tm-muted)' }}>状态</th>
                    <th style={{ padding: '12px', textAlign: 'center', fontSize: '12px', fontWeight: '600', color: 'var(--tm-muted)' }}>类型</th>
                    <th style={{ padding: '12px', textAlign: 'center', fontSize: '12px', fontWeight: '600', color: 'var(--tm-muted)' }}>番茄钟</th>
                    <th style={{ padding: '12px', textAlign: 'center', fontSize: '12px', fontWeight: '600', color: 'var(--tm-muted)' }}>总时长</th>
                    <th style={{ padding: '12px', textAlign: 'center', fontSize: '12px', fontWeight: '600', color: 'var(--tm-muted)' }}>总结数</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedTaskDetails.map((task, index) => (
                    <tr
                      key={index}
                      style={{
                        borderBottom: '1px solid var(--tm-border)',
                        transition: 'background-color 0.2s'
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--tm-bg)'}
                      onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'var(--tm-surface)'}
                    >
                      <td style={{ padding: '12px', fontSize: '14px', color: 'var(--tm-text)' }}>{task.name}</td>
                      <td style={{ padding: '12px', textAlign: 'center' }}>
                        <span style={{
                          padding: '4px 8px',
                          borderRadius: 'var(--tm-r-lg)',
                          fontSize: '12px',
                          fontWeight: '500',
                          backgroundColor: `color-mix(in srgb, ${getStatusColor(task.status)} 13%, transparent)`,
                          color: getStatusColor(task.status)
                        }}>
                          {getStatusText(task.status)}
                        </span>
                      </td>
                      <td style={{ padding: '12px', textAlign: 'center', fontSize: '14px', color: 'var(--tm-muted)' }}>{task.type}</td>
                      <td style={{ padding: '12px', textAlign: 'center', fontSize: '14px', color: 'var(--tm-text)', fontWeight: '500' }}>{task.sessions}</td>
                      <td style={{ padding: '12px', textAlign: 'center', fontSize: '14px', color: 'var(--tm-text)', fontWeight: '500' }}>{formatDuration(task.duration)}</td>
                      <td style={{ padding: '12px', textAlign: 'center', fontSize: '14px', color: 'var(--tm-muted)' }}>{task.summaries}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div style={{ textAlign: 'center', padding: '32px', color: 'var(--tm-muted)' }}>
              还没有任务数据
            </div>
          )}
        </div>

        {/* 按任务类型统计表格 */}
        <div style={{
          backgroundColor: 'var(--tm-surface)',
          borderRadius: 'var(--tm-r-lg)',
          padding: '24px',
          boxShadow: 'var(--tm-shadow-md)',
          marginTop: '24px'
        }}>
          <h2 style={{ fontSize: '18px', fontWeight: '600', marginBottom: '20px', color: 'var(--tm-text)' }}>
            按类型统计
          </h2>

          {typeStats.length > 0 ? (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ backgroundColor: 'var(--tm-bg)', borderBottom: '2px solid var(--tm-border)' }}>
                    <th style={{ padding: '12px', textAlign: 'left', fontSize: '12px', fontWeight: '600', color: 'var(--tm-muted)' }}>任务类型</th>
                    <th style={{ padding: '12px', textAlign: 'center', fontSize: '12px', fontWeight: '600', color: 'var(--tm-muted)' }}>任务数</th>
                    <th style={{ padding: '12px', textAlign: 'center', fontSize: '12px', fontWeight: '600', color: 'var(--tm-muted)' }}>已完成</th>
                    <th style={{ padding: '12px', textAlign: 'center', fontSize: '12px', fontWeight: '600', color: 'var(--tm-muted)' }}>完成率</th>
                    <th style={{ padding: '12px', textAlign: 'center', fontSize: '12px', fontWeight: '600', color: 'var(--tm-muted)' }}>番茄钟数</th>
                    <th style={{ padding: '12px', textAlign: 'center', fontSize: '12px', fontWeight: '600', color: 'var(--tm-muted)' }}>总时长</th>
                    <th style={{ padding: '12px', textAlign: 'center', fontSize: '12px', fontWeight: '600', color: 'var(--tm-muted)' }}>平均时长</th>
                  </tr>
                </thead>
                <tbody>
                  {typeStats.map((stat, index) => {
                    const completionRate = stat.count > 0 ? (stat.completed / stat.count * 100).toFixed(1) : '0';
                    return (
                      <tr
                        key={index}
                        style={{
                          borderBottom: '1px solid var(--tm-border)',
                          transition: 'background-color 0.2s'
                        }}
                        onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--tm-bg)'}
                        onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'var(--tm-surface)'}
                      >
                        <td style={{ padding: '12px', fontSize: '14px', color: 'var(--tm-text)', fontWeight: '500' }}>{stat.type}</td>
                        <td style={{ padding: '12px', textAlign: 'center', fontSize: '14px', color: 'var(--tm-text)' }}>{stat.count}</td>
                        <td style={{ padding: '12px', textAlign: 'center', fontSize: '14px', color: 'var(--tm-success)', fontWeight: '500' }}>{stat.completed}</td>
                        <td style={{ padding: '12px', textAlign: 'center' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
                            <div style={{
                              width: '60px',
                              height: '6px',
                              backgroundColor: 'var(--tm-border)',
                              borderRadius: 'var(--tm-r-sm)',
                              overflow: 'hidden'
                            }}>
                              <div style={{
                                width: `${completionRate}%`,
                                height: '100%',
                                backgroundColor: 'var(--tm-success)',
                                transition: 'width 0.3s ease'
                              }} />
                            </div>
                            <span style={{ fontSize: '12px', color: 'var(--tm-muted)', minWidth: '40px' }}>{completionRate}%</span>
                          </div>
                        </td>
                        <td style={{ padding: '12px', textAlign: 'center', fontSize: '14px', color: 'var(--tm-text)', fontWeight: '500' }}>{stat.sessions}</td>
                        <td style={{ padding: '12px', textAlign: 'center', fontSize: '14px', color: 'var(--tm-text)', fontWeight: '500' }}>{formatDuration(stat.duration)}</td>
                        <td style={{ padding: '12px', textAlign: 'center', fontSize: '14px', color: 'var(--tm-muted)' }}>{formatDuration(stat.avgDuration)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div style={{ textAlign: 'center', padding: '32px', color: 'var(--tm-muted)' }}>
              还没有任务数据
            </div>
          )}
        </div>
      </main>

      {/* 历史任务对话框 */}
      {showHistoryDialog && (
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
          onClick={() => setShowHistoryDialog(false)}
        >
          <div
            style={{
              backgroundColor: 'var(--tm-surface)',
              borderRadius: 'var(--tm-r-lg)',
              padding: '24px',
              width: '90%',
              maxWidth: '900px',
              maxHeight: '80vh',
              overflow: 'auto',
              boxShadow: 'var(--tm-shadow-lg)',
              zIndex: 2001
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <h3 style={{ fontSize: '20px', fontWeight: '600', color: 'var(--tm-text)', margin: 0 }}>
                📜 历史任务（已完成）
              </h3>
              <button
                onClick={() => setShowHistoryDialog(false)}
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

            {historyTasks.length > 0 ? (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ backgroundColor: 'var(--tm-bg)', borderBottom: '2px solid var(--tm-border)' }}>
                      <th style={{ padding: '12px', textAlign: 'left', fontSize: '12px', fontWeight: '600', color: 'var(--tm-muted)' }}>任务名称</th>
                      <th style={{ padding: '12px', textAlign: 'center', fontSize: '12px', fontWeight: '600', color: 'var(--tm-muted)' }}>完成时间</th>
                      <th style={{ padding: '12px', textAlign: 'center', fontSize: '12px', fontWeight: '600', color: 'var(--tm-muted)' }}>类型</th>
                      <th style={{ padding: '12px', textAlign: 'center', fontSize: '12px', fontWeight: '600', color: 'var(--tm-muted)' }}>优先级</th>
                      <th style={{ padding: '12px', textAlign: 'center', fontSize: '12px', fontWeight: '600', color: 'var(--tm-muted)' }}>番茄钟</th>
                      <th style={{ padding: '12px', textAlign: 'center', fontSize: '12px', fontWeight: '600', color: 'var(--tm-muted)' }}>总时长</th>
                      <th style={{ padding: '12px', textAlign: 'center', fontSize: '12px', fontWeight: '600', color: 'var(--tm-muted)' }}>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historyTasks.map((task: StoredTask, index: number) => (
                      <tr
                        key={index}
                        style={{
                          borderBottom: '1px solid var(--tm-border)',
                          transition: 'background-color 0.2s'
                        }}
                        onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--tm-bg)'}
                        onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'var(--tm-surface)'}
                      >
                        <td style={{ padding: '12px', fontSize: '14px', color: 'var(--tm-text)' }}>{task.title}</td>
                        <td style={{ padding: '12px', textAlign: 'center', fontSize: '12px', color: 'var(--tm-muted)' }}>
                          {new Date(task.completedAt).toLocaleString('zh-CN', {
                            year: 'numeric',
                            month: '2-digit',
                            day: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit'
                          })}
                        </td>
                        <td style={{ padding: '12px', textAlign: 'center', fontSize: '14px', color: 'var(--tm-muted)' }}>{task.type}</td>
                        <td style={{ padding: '12px', textAlign: 'center' }}>
                          <span style={{
                            padding: '4px 8px',
                            borderRadius: 'var(--tm-r-lg)',
                            fontSize: '12px',
                            fontWeight: '500',
                            backgroundColor: `color-mix(in srgb, ${getPriorityColor(task.priority)} 13%, transparent)`,
                            color: getPriorityColor(task.priority)
                          }}>
                            {task.priority === 'high' ? '高' : task.priority === 'medium' ? '中' : '低'}
                          </span>
                        </td>
                        <td style={{ padding: '12px', textAlign: 'center', fontSize: '14px', color: 'var(--tm-text)', fontWeight: '500' }}>{task.completedSessions || 0}</td>
                        <td style={{ padding: '12px', textAlign: 'center', fontSize: '14px', color: 'var(--tm-text)', fontWeight: '500' }}>{formatDuration(task.totalDuration || 0)}</td>
                        <td style={{ padding: '12px', textAlign: 'center' }}>
                          <button
                            onClick={() => setSelectedHistoryTask(task)}
                            style={{
                              padding: '4px 12px',
                              backgroundColor: 'var(--tm-primary)',
                              color: 'var(--tm-on-color)',
                              border: 'none',
                              borderRadius: 'var(--tm-r-sm)',
                              fontSize: '12px',
                              cursor: 'pointer'
                            }}
                          >
                            查看详情
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div style={{ textAlign: 'center', padding: '32px', color: 'var(--tm-muted)' }}>
                没有历史任务记录
              </div>
            )}
          </div>
        </div>
      )}

      {/* 历史任务详情对话框 */}
      {selectedHistoryTask && (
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
            zIndex: 3000
          }}
          onClick={() => setSelectedHistoryTask(null)}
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
              zIndex: 3001
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', marginBottom: '20px' }}>
              <div>
                <h3 style={{ fontSize: '20px', fontWeight: '600', color: 'var(--tm-text)', marginBottom: '8px' }}>
                  {selectedHistoryTask.title}
                </h3>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <span style={{
                    padding: '2px 8px',
                    borderRadius: 'var(--tm-r-lg)',
                    fontSize: '12px',
                    fontWeight: '500',
                    backgroundColor: 'var(--tm-success-soft)',
                    color: 'var(--tm-success)'
                  }}>
                    已完成
                  </span>
                  <span style={{
                    padding: '2px 8px',
                    borderRadius: 'var(--tm-r-lg)',
                    fontSize: '12px',
                    fontWeight: '500',
                    backgroundColor: `color-mix(in srgb, ${getPriorityColor(selectedHistoryTask.priority)} 13%, transparent)`,
                    color: getPriorityColor(selectedHistoryTask.priority)
                  }}>
                    {selectedHistoryTask.priority === 'high' ? '高' : selectedHistoryTask.priority === 'medium' ? '中' : '低'}优先级
                  </span>
                  <span style={{ fontSize: '12px', color: 'var(--tm-muted)' }}>
                    {selectedHistoryTask.type}
                  </span>
                </div>
              </div>
              <button
                onClick={() => setSelectedHistoryTask(null)}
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

            {/* 完成时间 */}
            <div style={{ marginBottom: '20px', padding: '12px', backgroundColor: 'var(--tm-success-soft)', borderRadius: 'var(--tm-r-md)', border: '1px solid var(--tm-success-border)' }}>
              <div style={{ fontSize: '12px', color: 'var(--tm-success-strong)', marginBottom: '4px' }}>完成时间</div>
              <div style={{ fontSize: '14px', color: 'var(--tm-success-strong)', fontWeight: '500' }}>
                {new Date(selectedHistoryTask.completedAt).toLocaleString('zh-CN', {
                  year: 'numeric',
                  month: '2-digit',
                  day: '2-digit',
                  hour: '2-digit',
                  minute: '2-digit'
                })}
              </div>
            </div>

            {/* 统计信息 */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px', marginBottom: '20px' }}>
              <div>
                <div style={{ fontSize: '12px', color: 'var(--tm-muted)', marginBottom: '4px' }}>完成番茄钟</div>
                <div style={{ fontSize: '20px', fontWeight: '600', color: 'var(--tm-text)' }}>
                  {selectedHistoryTask.completedSessions || 0}
                </div>
              </div>
              <div>
                <div style={{ fontSize: '12px', color: 'var(--tm-muted)', marginBottom: '4px' }}>总时长</div>
                <div style={{ fontSize: '20px', fontWeight: '600', color: 'var(--tm-text)' }}>
                  {formatDuration(selectedHistoryTask.totalDuration || 0)}
                </div>
              </div>
              <div>
                <div style={{ fontSize: '12px', color: 'var(--tm-muted)', marginBottom: '4px' }}>总结记录</div>
                <div style={{ fontSize: '20px', fontWeight: '600', color: 'var(--tm-text)' }}>
                  {selectedHistoryTask.summaries?.length || 0}
                </div>
              </div>
            </div>

            {/* 总结记录列表 */}
            <div>
              <h4 style={{ fontSize: '16px', fontWeight: '600', color: 'var(--tm-text)', marginBottom: '12px' }}>
                工作总结记录
              </h4>
              {selectedHistoryTask.summaries && selectedHistoryTask.summaries.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {[...selectedHistoryTask.summaries]
                    .sort((a: TaskSummary, b: TaskSummary) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
                    .map((summary: TaskSummary) => (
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
                onClick={() => setSelectedHistoryTask(null)}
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

      {/* 浮动番茄钟窗口 */}
      {isRunning && <FloatingTomatoTimer />}
    </div>
  );
};

export default StatisticsPage;

