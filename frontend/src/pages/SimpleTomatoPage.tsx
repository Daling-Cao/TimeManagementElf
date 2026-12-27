import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTomatoStore } from '../core/store/tomatoStore';
import { readStoredList } from '../core/services/storedList';
import { alertDialog, confirmDialog } from '../core/services/dialogs';
import { BREAK_MINUTES, useBreakStore } from '../core/store/breakStore';
import { openDailyPlanner } from '../core/dailyPlan';
import { openTaskSearch } from '../core/taskSearch';
import { rewardForTask, rewardForSession } from '../core/figureRewards';

import UiThemeSwitcher from '../components/UiThemeSwitcher';
import { useUiTheme } from '../core/uiTheme';
import TaskTypeOptions from '../components/TaskTypeOptions';
import { getDefaultTaskType } from '../core/taskTypes';

interface Task {
  id: string;
  title: string;
  status: 'pending' | 'in_progress' | 'completed';
  priority: 'low' | 'medium' | 'high';
  type: string;
  summaries?: unknown[];
  totalDuration?: number;
  completedSessions?: number;
  startedAt?: string;
  completedAt?: string;
}

const RING_LEN = 2 * Math.PI * 104;
const PIXEL_BLOCKS = 20;

const workedMinutes = (plannedMin: number, remainingSec: number) =>
  Math.max(0, Math.round((plannedMin * 60 - remainingSec) / 60));

const SimpleTomatoPage: React.FC = () => {
  const navigate = useNavigate();
  const uiTheme = useUiTheme();
  const [searchParams] = useSearchParams();
  // 使用全局状态
  const {
    timeRemaining,
    isRunning,
    isPaused,
    warmingUp,
    selectedDuration,
    sessionStartTime,
    currentTask,
    start,
    pause,
    resume,
    stop,
    reset,
    setCurrentTask,
    setSelectedDuration
  } = useTomatoStore();

  // 本地状态（仅用于总结对话框）
  const [showSummaryDialog, setShowSummaryDialog] = useState(false);
  const [summary, setSummary] = useState('');
  const [sessionCompleted, setSessionCompleted] = useState(false);

  // 快速任务创建相关状态
  const [showQuickTaskForm, setShowQuickTaskForm] = useState(false);
  const [quickTaskTitle, setQuickTaskTitle] = useState('');
  const [quickTaskPriority, setQuickTaskPriority] = useState<Task['priority']>('medium');
  const [quickTaskType, setQuickTaskType] = useState<string>(getDefaultTaskType);
  const [isCustomType, setIsCustomType] = useState(false);
  const [customTypeInput, setCustomTypeInput] = useState('');

  // 从 Hash 路由的查询参数加载任务和处理 action
  useEffect(() => {
    const taskId = searchParams.get('taskId');
    const action = searchParams.get('action');

    if (taskId) {
      const task = readStoredList<Task>('tasks').find(t => String(t.id) === String(taskId));
      if (task) {
        setCurrentTask(task);
      }
    }

    // 处理停止操作
    if (action === 'stop') {
      if (isRunning || isPaused) {
        stop();
        setSessionCompleted(false);
        setShowSummaryDialog(true);
      }
      navigate('/tomato', { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // 请求通知权限
  useEffect(() => {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission();
    }
  }, []);

  // 从别的页回来时，如果上一个番茄钟已结束（归零或手动停止）但还没写总结，补弹对话框。
  // stop() 会保留 sessionStartTime，写完总结或「开始番茄钟」都会 reset() 清掉，不会误弹。
  useEffect(() => {
    const state = useTomatoStore.getState();
    if (!state.isRunning && !state.isPaused && state.sessionStartTime) {
      setSessionCompleted(state.timeRemaining === 0);
      setShowSummaryDialog(true);
    }
  }, []);

  // 本页停留期间倒计时归零
  useEffect(() => {
    return useTomatoStore.subscribe((state, prev) => {
      if (prev.timeRemaining > 0 && state.timeRemaining === 0 && !state.isRunning) {
        setSessionCompleted(true);
        setShowSummaryDialog(true);
      }
    });
  }, []);

  const saveTomatoSession = (completed: boolean, summaryText: string, taskRef?: Task | null) => {
    if (!sessionStartTime) return;

    const endTime = new Date();
    const startTime = new Date(sessionStartTime); // 从字符串转换为 Date
    
    // 实际工作时长（分钟）：只算倒计时真正走过的时间，暂停不计入
    const actualDurationMinutes = workedMinutes(selectedDuration, timeRemaining);

    // 使用传入的 taskRef 或 currentTask
    const task = taskRef || currentTask;

    const sessionId = Date.now().toString();
    const session = {
      id: sessionId,
      startTime: startTime.toISOString(),
      endTime: endTime.toISOString(),
      duration: actualDurationMinutes, // 使用实际时长
      plannedDuration: selectedDuration, // 保存计划时长
      completed,
      taskId: task?.id || null,
      summary: summaryText
    };

    try {
      const sessions = readStoredList<unknown>('tomatoSessions');
      sessions.push(session);
      localStorage.setItem('tomatoSessions', JSON.stringify(sessions));
      // 完整倒计时走完 + 工作记录已写入 → 奖励一根猫条
      if (completed) rewardForSession(sessionId);

      if (task) {
        const tasks = readStoredList<Task>('tasks');
        const taskIndex = tasks.findIndex(t => t.id === task.id);

        if (taskIndex !== -1) {
          const taskToUpdate = tasks[taskIndex];
          const newSummary = {
            id: Date.now().toString(),
            sessionId: sessionId,
            summary: summaryText,
            timestamp: new Date().toISOString(),
            duration: actualDurationMinutes,
            completed: completed
          };

          tasks[taskIndex] = {
            ...taskToUpdate,
            summaries: [...(taskToUpdate.summaries || []), newSummary],
            totalDuration: (taskToUpdate.totalDuration || 0) + actualDurationMinutes,
            completedSessions: (taskToUpdate.completedSessions || 0) + (completed ? 1 : 0)
          };

          localStorage.setItem('tasks', JSON.stringify(tasks));
          if (currentTask && currentTask.id === task.id) {
            setCurrentTask(tasks[taskIndex]);
          }
        }
      }
    } catch (err) {
      console.error('保存番茄钟会话失败:', err);
    }
  };

  const handleSaveSummary = (taskCompleted: boolean) => {
    const taskToSave = currentTask;

    saveTomatoSession(sessionCompleted, summary, taskToSave);

    if (taskCompleted && taskToSave) {
      try {
        const tasks = readStoredList<Task>('tasks');
        const taskIndex = tasks.findIndex(t => t.id === taskToSave.id);

        if (taskIndex !== -1) {
          tasks[taskIndex].status = 'completed';
          tasks[taskIndex].completedAt = new Date().toISOString();
          localStorage.setItem('tasks', JSON.stringify(tasks));
          // 完成一个任务 → 奖励一小包猫粮（够吃两次）
          rewardForTask(taskToSave.id);
        }
      } catch (err) {
        console.error('更新任务状态失败:', err);
      }
      // 每完成一个任务自动进入休息（见 BreakOverlay）
      useBreakStore.getState().start(BREAK_MINUTES, taskToSave.title);
    }

    setShowSummaryDialog(false);
    setSummary('');
    setSessionCompleted(false);
    reset();
    setCurrentTask(null);

    if (taskToSave) {
      navigate('/tasks');
    }
  };

  const formatTime = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const handleStart = () => {
    // 双重检查：确保不会在已有计时时启动新的
    if (isRunning || isPaused) {
      alertDialog('已有番茄钟正在运行或暂停中，请先完成当前番茄钟。');
      return;
    }
    
    // 如果没有选择任务，显示快速任务创建表单
    if (!currentTask) {
      setShowQuickTaskForm(true);
      return;
    }
    
    start(selectedDuration, currentTask);
  };

  const handleTypeChange = (value: string) => {
    if (value === 'custom') {
      setIsCustomType(true);
      setQuickTaskType('');
    } else {
      setIsCustomType(false);
      setQuickTaskType(value);
      setCustomTypeInput('');
    }
  };

  const handleCreateQuickTask = () => {
    if (!quickTaskTitle.trim()) {
      alertDialog('请输入任务标题');
      return;
    }

    const finalType = isCustomType ? customTypeInput.trim() || '其他' : quickTaskType;
    
    // 创建新任务
    const newTask: Task = {
      id: Date.now().toString(),
      title: quickTaskTitle.trim(),
      status: 'in_progress',
      priority: quickTaskPriority,
      type: finalType,
      summaries: [],
      totalDuration: 0,
      completedSessions: 0,
      startedAt: new Date().toISOString()
    };

    // 保存到 localStorage
    const tasks = readStoredList<Task>('tasks');
    tasks.push(newTask);
    localStorage.setItem('tasks', JSON.stringify(tasks));

    // 设置为当前任务并开始番茄钟
    setCurrentTask(newTask);
    setShowQuickTaskForm(false);
    setQuickTaskTitle('');
    setQuickTaskPriority('medium');
    setQuickTaskType(getDefaultTaskType());
    setIsCustomType(false);
    setCustomTypeInput('');
    
    // 开始番茄钟
    start(selectedDuration, newTask);
  };

  const handlePause = () => {
    pause();
  };

  const handleResume = () => {
    resume();
  };

  const handleStop = () => {
    if (confirmDialog('确定要停止吗？')) {
      stop();
      setSessionCompleted(false);
      setShowSummaryDialog(true);
    }
  };

  const progressPercentage = selectedDuration > 0 
    ? ((selectedDuration * 60 - timeRemaining) / (selectedDuration * 60)) * 100 
    : 0;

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
              🍅 番茄钟
            </h1>
            <nav style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
              <a href="#/tasks" style={{ color: 'var(--tm-muted)', textDecoration: 'none' }}>任务列表</a>
              <a href="#/tomato" style={{ color: 'var(--tm-primary)', fontWeight: '500', textDecoration: 'none' }}>番茄钟</a>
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
      <main style={{ maxWidth: '600px', margin: '0 auto', padding: '32px 16px' }}>
        <div style={{
          backgroundColor: 'var(--tm-surface)',
          borderRadius: 'var(--tm-r-lg)',
          boxShadow: 'var(--tm-shadow-md)',
          padding: '32px'
        }}>
          {/* 当前任务显示 */}
          {currentTask && (
            <div style={{
              marginBottom: '24px',
              padding: '16px',
              backgroundColor: 'var(--tm-info-soft)',
              borderRadius: 'var(--tm-r-md)',
              border: '1px solid var(--tm-info-border)'
            }}>
              <div style={{ fontSize: '12px', color: 'var(--tm-info)', marginBottom: '4px' }}>
                当前任务
              </div>
              <div style={{ fontSize: '18px', fontWeight: '600', color: 'var(--tm-info-strong)' }}>
                {currentTask.title}
              </div>
            </div>
          )}

          {/* Timer Display：马卡龙主题是圆环，像素主题是方块条，其余是进度条 */}
          <div style={{ textAlign: 'center', marginBottom: '32px' }}>
            {uiTheme === 'macaron' || uiTheme === 'nightelf' ? (
              <div style={{ position: 'relative', width: 240, height: 240, margin: '0 auto 8px' }}>
                <svg className="tm-ring" viewBox="0 0 240 240" width="240" height="240">
                  <circle className="tm-ring-track" cx="120" cy="120" r="104" fill="none" strokeWidth="18" />
                  <circle
                    className="tm-ring-bar"
                    cx="120" cy="120" r="104" fill="none" strokeWidth="18" strokeLinecap="round"
                    stroke={isRunning ? 'var(--tm-danger)' : 'var(--tm-success)'}
                    strokeDasharray={RING_LEN}
                    strokeDashoffset={RING_LEN * (1 - progressPercentage / 100)}
                    transform="rotate(-90 120 120)"
                  />
                </svg>
                <h2
                  style={{
                    position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
                    margin: 0, fontSize: '56px',
                    color: isRunning ? 'var(--tm-primary)' : 'var(--tm-muted)',
                    fontFamily: 'var(--tm-font-num)'
                  }}
                >
                  {formatTime(timeRemaining)}
                </h2>
              </div>
            ) : (
              <h2 style={{
                fontSize: uiTheme === 'pixel' ? '48px' : '64px',
                fontWeight: 'bold',
                color: isRunning ? 'var(--tm-danger)' : 'var(--tm-muted)',
                margin: uiTheme === 'pixel' ? '16px 0 28px' : '0 0 16px',
                fontFamily: 'var(--tm-font-num)'
              }}>
                {formatTime(timeRemaining)}
              </h2>
            )}

            {uiTheme === 'pixel' ? (
              <div className={`tm-pixel-bar${isRunning ? ' running' : ''}`}>
                {Array.from({ length: PIXEL_BLOCKS }, (_, i) => (
                  <span key={i} className={i < Math.round(progressPercentage / 100 * PIXEL_BLOCKS) ? 'on' : undefined} />
                ))}
              </div>
            ) : uiTheme !== 'macaron' && uiTheme !== 'nightelf' && (
              <div style={{
                width: '100%',
                height: '8px',
                backgroundColor: 'var(--tm-border)',
                borderRadius: 'var(--tm-r-sm)',
                overflow: 'hidden',
                marginBottom: '24px'
              }}>
                <div style={{
                  width: `${progressPercentage}%`,
                  height: '100%',
                  backgroundColor: isRunning ? 'var(--tm-danger)' : 'var(--tm-success)',
                  transition: 'width 1s linear'
                }} />
              </div>
            )}
            {warmingUp && (
              <p style={{ color: 'var(--tm-muted)', fontSize: '14px', margin: '8px 0 0' }}>
                🐾 小猫正跑去工位，到了就开始计时…
              </p>
            )}
          </div>

          {/* Controls */}
          {!isRunning && !isPaused ? (
            <div>
              {/* Duration Selection */}
              <div style={{ marginBottom: '24px' }}>
                <label style={{
                  display: 'block',
                  fontSize: '14px',
                  fontWeight: '500',
                  color: 'var(--tm-text-2)',
                  marginBottom: '12px'
                }}>
                  选择时长（分钟）
                </label>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  {[15, 25, 30, 45, 60].map(duration => (
                    <button
                      key={duration}
                      onClick={() => setSelectedDuration(duration)}
                      style={{
                        flex: '1',
                        minWidth: '60px',
                        padding: '12px',
                        backgroundColor: selectedDuration === duration ? 'var(--tm-danger)' : 'var(--tm-surface-alt)',
                        color: selectedDuration === duration ? 'var(--tm-on-color)' : 'var(--tm-text-2)',
                        border: 'none',
                        borderRadius: 'var(--tm-r-md)',
                        fontSize: '16px',
                        fontWeight: '600',
                        cursor: 'pointer'
                      }}
                    >
                      {duration}
                    </button>
                  ))}
                </div>
              </div>

              <button
                onClick={handleStart}
                style={{
                  width: '100%',
                  padding: '16px',
                  backgroundColor: 'var(--tm-danger)',
                  color: 'var(--tm-on-color)',
                  border: 'none',
                  borderRadius: 'var(--tm-r-md)',
                  fontSize: '18px',
                  fontWeight: '600',
                  cursor: 'pointer'
                }}
              >
                {currentTask ? '开始专注 🍅' : '创建任务并开始 🍅'}
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', gap: '12px' }}>
              {isPaused ? (
                <button
                  onClick={handleResume}
                  style={{
                    flex: 1,
                    padding: '16px',
                    backgroundColor: 'var(--tm-success)',
                    color: 'var(--tm-on-color)',
                    border: 'none',
                    borderRadius: 'var(--tm-r-md)',
                    fontSize: '16px',
                    fontWeight: '600',
                    cursor: 'pointer'
                  }}
                >
                  继续
                </button>
              ) : (
                <button
                  onClick={handlePause}
                  style={{
                    flex: 1,
                    padding: '16px',
                    backgroundColor: 'var(--tm-warning)',
                    color: 'var(--tm-on-color)',
                    border: 'none',
                    borderRadius: 'var(--tm-r-md)',
                    fontSize: '16px',
                    fontWeight: '600',
                    cursor: 'pointer'
                  }}
                >
                  暂停
                </button>
              )}
              
              <button
                onClick={handleStop}
                style={{
                  flex: 1,
                  padding: '16px',
                  backgroundColor: 'var(--tm-danger)',
                  color: 'var(--tm-on-color)',
                  border: 'none',
                  borderRadius: 'var(--tm-r-md)',
                  fontSize: '16px',
                  fontWeight: '600',
                  cursor: 'pointer'
                }}
              >
                停止
              </button>
            </div>
          )}

          {/* Tips */}
          <div style={{
            marginTop: '24px',
            padding: '16px',
            backgroundColor: 'var(--tm-info-soft)',
            borderRadius: 'var(--tm-r-md)',
            fontSize: '14px',
            color: 'var(--tm-info-strong)'
          }}>
            <div style={{ fontWeight: '600', marginBottom: '8px' }}>💡 番茄工作法</div>
            <ul style={{ margin: 0, paddingLeft: '20px' }}>
              <li>专注工作25分钟</li>
              <li>休息5分钟</li>
              <li>4个番茄钟后休息15-30分钟</li>
            </ul>
          </div>
        </div>
      </main>

      {/* 总结对话框 */}
      {showSummaryDialog && (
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
            <h3 style={{ fontSize: '20px', fontWeight: '600', color: 'var(--tm-text)', marginBottom: '8px' }}>
              {sessionCompleted ? '🎉 番茄钟完成！' : '⏸️ 番茄钟中断'}
            </h3>

            {/* 显示实际工作时长 */}
            {sessionStartTime && (
              <div style={{
                fontSize: '14px',
                color: 'var(--tm-muted)',
                marginBottom: '12px',
                padding: '8px 12px',
                backgroundColor: 'var(--tm-surface-alt)',
                borderRadius: 'var(--tm-r-md)'
              }}>
                实际工作时长: <strong style={{ color: 'var(--tm-text)' }}>
                  {workedMinutes(selectedDuration, timeRemaining)} 分钟
                </strong>
              </div>
            )}

            <p style={{ fontSize: '14px', color: 'var(--tm-muted)', marginBottom: '20px' }}>
              {sessionCompleted 
                ? '恭喜完成一个番茄钟！请写下这段时间的工作总结。'
                : '番茄钟已中断，请简单记录一下工作内容。'}
            </p>

            {/* 总结输入 */}
            <div style={{ marginBottom: '20px' }}>
              <label style={{ display: 'block', fontSize: '14px', fontWeight: '500', color: 'var(--tm-text-2)', marginBottom: '8px' }}>
                工作总结
              </label>
              <textarea
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="请输入本次工作的总结..."
                autoFocus
                rows={4}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  border: '1px solid var(--tm-border-strong)',
                  borderRadius: 'var(--tm-r-md)',
                  fontSize: '14px',
                  boxSizing: 'border-box',
                  resize: 'vertical'
                }}
              />
            </div>

            {/* 任务完成询问 */}
            {currentTask && currentTask.status !== 'completed' && (
              <div style={{
                marginBottom: '20px',
                padding: '16px',
                backgroundColor: 'var(--tm-warning-soft)',
                borderRadius: 'var(--tm-r-md)',
                border: '1px solid var(--tm-warning-border)'
              }}>
                <div style={{ fontSize: '14px', fontWeight: '500', color: 'var(--tm-warning-strong)', marginBottom: '8px' }}>
                  任务状态
                </div>
                <div style={{ fontSize: '14px', color: 'var(--tm-warning-strong)' }}>
                  任务「{currentTask.title}」是否已完成？
                </div>
              </div>
            )}

            {/* 按钮 */}
            <div style={{ display: 'flex', gap: '12px' }}>
              {currentTask && currentTask.status !== 'completed' ? (
                <>
                  <button
                    onClick={() => handleSaveSummary(false)}
                    style={{
                      flex: 1,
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
                    任务未完成
                  </button>
                  <button
                    onClick={() => handleSaveSummary(true)}
                    style={{
                      flex: 1,
                      padding: '10px 20px',
                      backgroundColor: 'var(--tm-success)',
                      color: 'var(--tm-on-color)',
                      border: 'none',
                      borderRadius: 'var(--tm-r-md)',
                      fontSize: '14px',
                      fontWeight: '500',
                      cursor: 'pointer'
                    }}
                  >
                    任务已完成
                  </button>
                </>
              ) : (
                <button
                  onClick={() => handleSaveSummary(false)}
                  style={{
                    width: '100%',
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
                  保存总结
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 快速任务创建对话框 */}
      {showQuickTaskForm && (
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
          onClick={() => setShowQuickTaskForm(false)}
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
              快速创建任务
            </h3>

            {/* 任务标题 */}
            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '14px', fontWeight: '500', color: 'var(--tm-text-2)', marginBottom: '8px' }}>
                任务标题 <span style={{ color: 'var(--tm-danger)' }}>*</span>
              </label>
              <input
                type="text"
                value={quickTaskTitle}
                onChange={(e) => setQuickTaskTitle(e.target.value)}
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
                  if (e.key === 'Enter') handleCreateQuickTask();
                }}
              />
            </div>

            {/* 优先级 */}
            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '14px', fontWeight: '500', color: 'var(--tm-text-2)', marginBottom: '8px' }}>
                优先级
              </label>
              <select
                value={quickTaskPriority}
                onChange={(e) => setQuickTaskPriority(e.target.value as Task['priority'])}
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

            {/* 任务类型 */}
            <div style={{ marginBottom: '24px' }}>
              <label style={{ display: 'block', fontSize: '14px', fontWeight: '500', color: 'var(--tm-text-2)', marginBottom: '8px' }}>
                任务类型
              </label>
              <select
                value={isCustomType ? 'custom' : quickTaskType}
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
                <TaskTypeOptions current={quickTaskType} />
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

            {/* 按钮 */}
            <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
              <button
                onClick={() => setShowQuickTaskForm(false)}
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
                onClick={handleCreateQuickTask}
                disabled={!quickTaskTitle.trim()}
                style={{
                  padding: '10px 20px',
                  backgroundColor: quickTaskTitle.trim() ? 'var(--tm-danger)' : 'var(--tm-border-strong)',
                  color: 'var(--tm-on-color)',
                  border: 'none',
                  borderRadius: 'var(--tm-r-md)',
                  fontSize: '14px',
                  fontWeight: '500',
                  cursor: quickTaskTitle.trim() ? 'pointer' : 'not-allowed'
                }}
              >
                创建并开始
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SimpleTomatoPage;

