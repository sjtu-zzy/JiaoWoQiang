import { useState, useEffect, useCallback } from 'react';
import {
  LayoutGrid,
  ListChecks,
  CheckCircle2,
  Settings,
  LogOut,
  Clock,
  RefreshCw,
  Zap,
} from 'lucide-react';
import type {
  AuthState,
  ServerTimeState,
  SignUpTask,
  TaskLog,
} from './shared/types.ts';
import { LoginView } from './components/LoginView.tsx';
import { ActivityHall } from './components/ActivityHall.tsx';
import { TaskManager } from './components/TaskManager.tsx';
import { MySignUps } from './components/MySignUps.tsx';
import { SettingsView } from './components/SettingsView.tsx';

type TabKey = 'hall' | 'tasks' | 'signups' | 'settings';

export default function App() {
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [tab, setTab] = useState<TabKey>('hall');
  const [tasks, setTasks] = useState<SignUpTask[]>([]);
  const [logs, setLogs] = useState<TaskLog[]>([]);
  const [timeState, setTimeState] = useState<ServerTimeState>({
    offsetMs: 0,
    lastSyncedAt: '',
    rttMs: 0,
  });
  const [serverNow, setServerNow] = useState<Date>(new Date());
  const [syncingTime, setSyncingTime] = useState(false);

  const loadInitialData = useCallback(async () => {
    const [a, t, l, ts] = await Promise.all([
      window.jwq.auth.getState(),
      window.jwq.tasks.list(),
      window.jwq.tasks.logs(),
      window.jwq.activity.getServerTimeState(),
    ]);
    setAuth(a);
    setTasks(t);
    setLogs(l);
    setTimeState(ts);
  }, []);

  useEffect(() => {
    void loadInitialData();

    const unsubAuth = window.jwq.auth.onAuthChanged((state) => {
      setAuth(state);
      if (state.authenticated) {
        void window.jwq.activity.getServerTimeState().then(setTimeState);
      }
    });
    const unsubTasks = window.jwq.tasks.onTasksUpdated(setTasks);
    const unsubLogs = window.jwq.tasks.onLogAdded((log) => {
      setLogs((prev) => [log, ...prev].slice(0, 400));
    });

    return () => {
      unsubAuth();
      unsubTasks();
      unsubLogs();
    };
  }, [loadInitialData]);

  useEffect(() => {
    if (!auth?.authenticated) return;
    const timer = setInterval(() => {
      setServerNow(new Date(Date.now() + timeState.offsetMs));
    }, 1000);
    return () => clearInterval(timer);
  }, [auth?.authenticated, timeState.offsetMs]);

  const handleSyncTime = async () => {
    setSyncingTime(true);
    try {
      const res = await window.jwq.activity.syncServerTime();
      if (res.ok && res.data) {
        setTimeState(res.data);
      }
    } finally {
      setSyncingTime(false);
    }
  };

  const handleLogout = async () => {
    await window.jwq.auth.logout();
  };

  const activeTaskCount = tasks.filter(
    (t) => t.status === 'waiting' || t.status === 'monitoring' || t.status === 'running',
  ).length;
  const manualCount = tasks.filter((t) => t.status === 'manual_required').length;

  if (auth === null) {
    return (
      <div className="h-screen flex items-center justify-center bg-slate-50 text-slate-500 text-sm">
        <RefreshCw className="w-4 h-4 mr-2 animate-spin text-rose-600" />
        正在初始化交我抢...
      </div>
    );
  }

  if (!auth.authenticated) {
    return <LoginView onSuccess={setAuth} />;
  }

  const navItems: Array<{ key: TabKey; label: string; icon: typeof LayoutGrid; badge?: number; badgeColor?: string }> = [
    { key: 'hall', label: '活动大厅', icon: LayoutGrid },
    {
      key: 'tasks',
      label: '自动任务',
      icon: ListChecks,
      badge: manualCount > 0 ? manualCount : activeTaskCount > 0 ? activeTaskCount : undefined,
      badgeColor: manualCount > 0 ? 'bg-amber-500 text-white' : 'bg-rose-600 text-white',
    },
    { key: 'signups', label: '我的报名', icon: CheckCircle2 },
    { key: 'settings', label: '偏好设置', icon: Settings },
  ];

  return (
    <div className="h-screen flex bg-slate-50 text-slate-900 overflow-hidden">
      {/* Left Sidebar */}
      <aside className="w-56 shrink-0 bg-slate-900 text-slate-100 flex flex-col justify-between">
        <div>
          <div className="px-5 py-5 flex items-center gap-3 border-b border-slate-800">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-rose-600 to-rose-800 flex items-center justify-center shadow-lg shadow-rose-950/50">
              <Zap className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="font-bold tracking-wide text-base leading-tight">交我抢</div>
              <div className="text-[11px] text-slate-400">第二课堂自动报名</div>
            </div>
          </div>

          <nav className="p-3 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-rose-600 text-white shadow-sm'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </span>
                  {item.badge !== undefined && (
                    <span
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                        active ? 'bg-white/25 text-white' : item.badgeColor
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* User info footer */}
        <div className="p-3 border-t border-slate-800">
          <div className="bg-slate-800/80 rounded-xl p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-medium truncate">
                  {auth.user?.name || auth.user?.account || '已登录用户'}
                </div>
                <div className="text-xs text-slate-400 truncate">
                  {auth.user?.account}
                </div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                title="退出登录"
                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-700/80 transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top bar */}
        <header className="h-14 shrink-0 bg-white border-b border-slate-200 px-6 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h1 className="text-base font-semibold text-slate-800">
              {tab === 'hall' && '第二课堂活动大厅'}
              {tab === 'tasks' && '自动报名任务与日志'}
              {tab === 'signups' && '我的报名记录'}
              {tab === 'settings' && '偏好与频率设置'}
            </h1>
            {manualCount > 0 && (
              <button
                type="button"
                onClick={() => setTab('tasks')}
                className="text-xs bg-amber-100 text-amber-800 border border-amber-200 px-2.5 py-1 rounded-full font-medium hover:bg-amber-200 transition-colors cursor-pointer"
              >
                {manualCount} 个活动待手动验证
              </button>
            )}
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-600">
            <div className="flex items-center gap-1.5 bg-slate-100 px-3 py-1.5 rounded-lg font-mono">
              <Clock className="w-3.5 h-3.5 text-slate-500" />
              <span>服务器时间：{serverNow.toLocaleTimeString('zh-CN', { hour12: false })}</span>
              <span className="text-slate-400">
                (偏差 {timeState.offsetMs >= 0 ? `+${timeState.offsetMs}` : timeState.offsetMs}ms)
              </span>
            </div>
            <button
              type="button"
              onClick={handleSyncTime}
              disabled={syncingTime}
              title="重新校准服务器时间"
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingTime ? 'animate-spin' : ''}`} />
              校时
            </button>
          </div>
        </header>

        {/* Tab views */}
        <main className="flex-1 overflow-y-auto p-6">
          {tab === 'hall' && (
            <ActivityHall
              onTaskCreated={() => setTab('tasks')}
              existingTasks={tasks}
            />
          )}
          {tab === 'tasks' && (
            <TaskManager
              tasks={tasks}
              logs={logs}
              serverOffsetMs={timeState.offsetMs}
              onClearLogs={async () => {
                await window.jwq.tasks.clearLogs();
                setLogs([]);
              }}
            />
          )}
          {tab === 'signups' && <MySignUps />}
          {tab === 'settings' && <SettingsView userAccount={auth.user?.account || ''} />}
        </main>
      </div>
    </div>
  );
}
