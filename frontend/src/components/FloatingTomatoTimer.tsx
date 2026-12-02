import React, { useState } from 'react';
import { useTomatoStore } from '../core/store/tomatoStore';
import { useNavigate } from 'react-router-dom';
import { confirmDialog } from '../core/services/dialogs';

const FloatingTomatoTimer: React.FC = () => {
  const { timeRemaining, isPaused, currentTask, pause, resume } = useTomatoStore();
  const [isMinimized, setIsMinimized] = useState(false);
  const navigate = useNavigate();

  const formatTime = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const handleNavigateToTomato = () => {
    navigate('/tomato');
  };

  const handleStop = () => {
    if (confirmDialog('确定要停止当前番茄钟吗？')) {
      navigate('/tomato?action=stop');
    }
  };

  if (isMinimized) {
    return (
      <div
        onClick={() => setIsMinimized(false)}
        style={{
          position: 'fixed',
          bottom: '20px',
          right: '20px',
          width: '60px',
          height: '60px',
          backgroundColor: 'var(--tm-danger)',
          borderRadius: '50%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          boxShadow: 'var(--tm-shadow-md)',
          zIndex: 1000,
          transition: 'transform 0.2s',
          fontSize: '24px'
        }}
        onMouseEnter={(e) => e.currentTarget.style.transform = 'scale(1.1)'}
        onMouseLeave={(e) => e.currentTarget.style.transform = 'scale(1)'}
      >
        🍅
      </div>
    );
  }

  return (
    <div
      style={{
        position: 'fixed',
        bottom: '20px',
        right: '20px',
        width: '280px',
        backgroundColor: 'rgba(255, 255, 255, 0.98)',
        borderRadius: 'var(--tm-r-lg)',
        padding: '16px',
        boxShadow: 'var(--tm-shadow-lg)',
        zIndex: 1000,
        border: '2px solid var(--tm-danger)'
      }}
    >
      {/* 标题栏 */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: '12px'
      }}>
        <div style={{
          fontSize: '14px',
          fontWeight: '600',
          color: 'var(--tm-danger)',
          display: 'flex',
          alignItems: 'center',
          gap: '6px'
        }}>
          🍅 番茄钟运行中
        </div>
        <button
          onClick={() => setIsMinimized(true)}
          style={{
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            fontSize: '16px',
            padding: '4px',
            color: 'var(--tm-muted)'
          }}
          title="最小化"
        >
          ➖
        </button>
      </div>

      {/* 任务名称 */}
      {currentTask && (
        <div style={{
          fontSize: '13px',
          color: 'var(--tm-text-2)',
          marginBottom: '12px',
          padding: '8px',
          backgroundColor: 'var(--tm-danger-soft)',
          borderRadius: 'var(--tm-r-md)',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap'
        }}>
          <strong>任务：</strong>{currentTask.title}
        </div>
      )}

      {/* 倒计时显示 */}
      <div
        onClick={handleNavigateToTomato}
        style={{
          fontSize: '32px',
          fontWeight: 'bold',
          color: isPaused ? 'var(--tm-warning)' : 'var(--tm-danger)',
          textAlign: 'center',
          marginBottom: '16px',
          fontFamily: 'var(--tm-font-num)',
          cursor: 'pointer',
          padding: '8px',
          borderRadius: 'var(--tm-r-md)',
          backgroundColor: isPaused ? 'var(--tm-warning-soft)' : 'var(--tm-danger-soft)',
          transition: 'background-color 0.2s'
        }}
        onMouseEnter={(e) => e.currentTarget.style.backgroundColor = isPaused ? 'var(--tm-warning-soft)' : 'var(--tm-danger-soft)'}
        onMouseLeave={(e) => e.currentTarget.style.backgroundColor = isPaused ? 'var(--tm-warning-soft)' : 'var(--tm-danger-soft)'}
        title="点击返回番茄钟页面"
      >
        ⏱️ {formatTime(timeRemaining)}
      </div>

      {/* 状态提示 */}
      {isPaused && (
        <div style={{
          fontSize: '12px',
          color: 'var(--tm-warning)',
          textAlign: 'center',
          marginBottom: '12px',
          fontWeight: '500'
        }}>
          ⏸️ 已暂停
        </div>
      )}

      {/* 控制按钮 */}
      <div style={{
        display: 'flex',
        gap: '8px',
        justifyContent: 'center'
      }}>
        <button
          onClick={isPaused ? resume : pause}
          style={{
            flex: 1,
            padding: '8px 16px',
            backgroundColor: isPaused ? 'var(--tm-success)' : 'var(--tm-warning)',
            color: 'var(--tm-on-color)',
            border: 'none',
            borderRadius: 'var(--tm-r-md)',
            fontSize: '13px',
            fontWeight: '500',
            cursor: 'pointer',
            transition: 'opacity 0.2s'
          }}
          onMouseEnter={(e) => e.currentTarget.style.opacity = '0.9'}
          onMouseLeave={(e) => e.currentTarget.style.opacity = '1'}
        >
          {isPaused ? '▶️ 继续' : '⏸️ 暂停'}
        </button>
        <button
          onClick={handleStop}
          style={{
            flex: 1,
            padding: '8px 16px',
            backgroundColor: 'var(--tm-danger)',
            color: 'var(--tm-on-color)',
            border: 'none',
            borderRadius: 'var(--tm-r-md)',
            fontSize: '13px',
            fontWeight: '500',
            cursor: 'pointer',
            transition: 'opacity 0.2s'
          }}
          onMouseEnter={(e) => e.currentTarget.style.opacity = '0.9'}
          onMouseLeave={(e) => e.currentTarget.style.opacity = '1'}
        >
          ⏹️ 停止
        </button>
      </div>

      {/* 点击提示 */}
      <div style={{
        fontSize: '11px',
        color: 'var(--tm-faint)',
        textAlign: 'center',
        marginTop: '8px'
      }}>
        点击时间返回番茄钟页面
      </div>
    </div>
  );
};

export default FloatingTomatoTimer;

