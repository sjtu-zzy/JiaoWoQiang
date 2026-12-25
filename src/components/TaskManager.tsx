import { useEffect, useState } from 'react';
import {
  Play,
  Pause,
  Trash2,
  ExternalLink,
  Zap,
  Radar,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  Clock,
  RefreshCw,
  Terminal,
} from 'lucide-react';
import type { SignUpTask, TaskLog } from '../shared/types.ts';

function parseStartMs(val: string | null): number | null {
  if (!val) return null;
  const iso = val.includes('T') ? val : val.replace(' ', 'T');
  const withTz = /([zZ]|[+-]\d{2}:\d{2})$/.test(iso) ? iso : `${iso}+08:00`;
  const ms = Date.parse(withTz);
  return Number.isNaN(ms) ? null : ms;
}

function formatCountdown(ms: number): string {
  if (ms <= 0) return '已到报名时间';
  const totalSec = Math.floor(ms / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (d > 0) return `${d}天 ${h}小时 ${m}分 ${s}秒`;
  if (h > 0) return `${h}小时 ${m}分 ${s}秒`;
  return `${m}分 ${String(s).padStart(2, '0')}秒`;
}

function statusBadge(status: SignUpTask['status']) {
  switch (status) {
    case 'waiting':
      return { label: '等待开抢', cls: 'bg-sky-100 text-sky-700', icon: Clock };
    case 'monitoring':
      return { label: '捡漏监控中', cls: 'bg-amber-100 text-amber-800', icon: Radar };
    case 'running':
      return { label: '正在提交', cls: 'bg-rose-100 text-rose-700', icon: RefreshCw };
    case 'succeeded':
      return { label: '报名成功', cls: 'bg-emerald-100 text-emerald-700', icon: CheckCircle2 };
    case 'failed':
      return { label: '报名失败', cls: 'bg-red-100 text-red-700', icon: XCircle };
    case 'manual_required':
      return { label: '需手动验证', cls: 'bg-amber-200 text-amber-900', icon: ShieldAlert };
    case 'paused':
      return { label: '已暂停', cls: 'bg-slate-200 text-slate-700', icon: Pause };
  }
}

export function TaskManager({
  tasks,
  logs,
  serverOffsetMs,
  onClearLogs,
}: {
  tasks: SignUpTask[];
  logs: TaskLog[];
  serverOffsetMs: number;
  onClearLogs: () => Promise<void>;
}) {
  const [nowMs, setNowMs] = useState(Date.now() + serverOffsetMs);

  useEffect(() => {
    const t = setInterval(() => {
      setNowMs(Date.now() + serverOffsetMs);
    }, 1000);
    return () => clearInterval(t);
  }, [serverOffsetMs]);

  const waitingCount = tasks.filter((t) => t.status === 'waiting').length;
  const monitorCount = tasks.filter((t) => t.status === 'monitoring').length;
  const manualCount = tasks.filter((t) => t.status === 'manual_required').length;
  const succeededCount = tasks.filter((t) => t.status === 'succeeded').length;
  const finishedCount = tasks.filter((t) => t.status === 'succeeded' || t.status === 'failed').length;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
      {/* Tasks list */}
      <div className="xl:col-span-2 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-800">
            任务队列（{tasks.length}）
          </h2>
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200">
              等待开抢 {waitingCount}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
              捡漏监控 {monitorCount}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300">
              需手动验证 {manualCount}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
              已成功 {succeededCount}
            </span>
            {finishedCount > 0 && (
              <button
                type="button"
                onClick={() => void window.jwq.tasks.clearCompleted()}
                className="ml-1 px-2.5 py-0.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                清空已完成 ({finishedCount})
              </button>
            )}
          </div>
        </div>

        {tasks.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 py-16 text-center text-slate-400 text-sm">
            暂无自动报名任务，请前往「活动大厅」选择活动加入队列。
          </div>
        ) : (
          <div className="space-y-3">
            {tasks.map((task) => {
              const badge = statusBadge(task.status);
              const BadgeIcon = badge.icon;
              const startMs = parseStartMs(task.registrationStart);
              const remaining = startMs !== null ? startMs - nowMs : null;

              return (
                <div
                  key={task.id}
                  className={`bg-white rounded-2xl border p-4 space-y-3 transition-all ${
                    task.status === 'manual_required'
                      ? 'border-amber-400 ring-1 ring-amber-200'
                      : 'border-slate-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full ${badge.cls}`}
                        >
                          <BadgeIcon
                            className={`w-3 h-3 ${task.status === 'running' ? 'animate-spin' : ''}`}
                          />
                          {badge.label}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                          {task.mode === 'scheduled' ? (
                            <>
                              <Zap className="w-3 h-3 text-rose-600" />
                              定时开抢
                            </>
                          ) : (
                            <>
                              <Radar className="w-3 h-3 text-amber-600" />
                              满员捡漏
                            </>
                          )}
                        </span>
                        {task.needCaptcha && (
                          <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                            需手动验证
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-semibold text-slate-900 truncate">
                        {task.activityName}
                      </h3>
                      <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-4 gap-y-0.5">
                        {task.registrationStart && (
                          <span>开抢时间：{task.registrationStart}</span>
                        )}
                        {task.mode === 'scheduled' &&
                          task.status === 'waiting' &&
                          remaining !== null && (
                            <span className="font-mono text-rose-600 font-medium">
                              倒计时：{formatCountdown(remaining)}
                            </span>
                          )}
                        <span>提交次数：{task.attempts}</span>
                        {task.mode === 'monitor' && <span>巡检次数：{task.pollCount}</span>}
                      </div>
                    </div>
                  </div>

                  {task.lastMessage && (
                    <div className="text-xs text-slate-600 bg-slate-50 rounded-xl px-3 py-2 border border-slate-100">
                      {task.lastMessage}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        void window.jwq.shell.openExternal(
                          task.status === 'manual_required'
                            ? task.officialSignUpUrl
                            : task.officialDetailUrl,
                        )
                      }
                      className={`inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-xl font-medium cursor-pointer ${
                        task.status === 'manual_required'
                          ? 'bg-amber-500 hover:bg-amber-600 text-white'
                          : 'border border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      {task.status === 'manual_required' ? '打开官方报名页完成验证' : '官方页面'}
                    </button>

                    <div className="flex items-center gap-1.5">
                      {task.status !== 'succeeded' && task.status !== 'running' && (
                        <button
                          type="button"
                          onClick={() => void window.jwq.tasks.triggerNow(task.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-medium cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" />
                          立即执行
                        </button>
                      )}

                      {task.status === 'waiting' || task.status === 'monitoring' ? (
                        <button
                          type="button"
                          onClick={() => void window.jwq.tasks.pause(task.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-medium cursor-pointer"
                        >
                          <Pause className="w-3.5 h-3.5" />
                          暂停
                        </button>
                      ) : task.status === 'paused' || task.status === 'failed' ? (
                        <button
                          type="button"
                          onClick={() => void window.jwq.tasks.resume(task.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-medium cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" />
                          恢复
                        </button>
                      ) : null}

                      <button
                        type="button"
                        onClick={() => void window.jwq.tasks.remove(task.id)}
                        className="p-1.5 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title="移除任务"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Real-time Logs */}
      <div className="bg-slate-900 text-slate-200 rounded-2xl border border-slate-800 flex flex-col max-h-[calc(100vh-120px)]">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
            <Terminal className="w-4 h-4 text-rose-400" />
            实时执行日志
          </div>
          <button
            type="button"
            onClick={() => void onClearLogs()}
            className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
          >
            清空
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2 font-mono text-[11px]">
          {logs.length === 0 ? (
            <div className="text-slate-500 text-center py-10">暂无日志记录</div>
          ) : (
            logs.map((log) => {
              const color =
                log.level === 'success'
                  ? 'text-emerald-400'
                  : log.level === 'warn'
                    ? 'text-amber-300'
                    : log.level === 'error'
                      ? 'text-rose-400'
                      : 'text-slate-300';
              return (
                <div key={log.id} className="leading-relaxed border-b border-slate-800/70 pb-1.5">
                  <div className="flex items-center justify-between text-[10px] text-slate-500">
                    <span>{new Date(log.timestamp).toLocaleTimeString('zh-CN', { hour12: false })}</span>
                    {log.activityName && (
                      <span className="truncate max-w-[160px] text-slate-400">{log.activityName}</span>
                    )}
                  </div>
                  <div className={color}>{log.message}</div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
