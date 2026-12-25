import crypto from 'node:crypto';
import type {
  ActivityDetail,
  AppSettings,
  CreateTaskInput,
  SignUpTask,
  TaskLog,
} from '../src/shared/types.ts';
import type { SignUpSubmitResult } from './activityApi.ts';
import { buildOfficialUrls } from './activityApi.ts';
import { buildFormValue } from './formFiller.ts';

export interface SchedulerApi {
  getServerNowMs: () => number;
  getActivityDetail: (id: number) => Promise<ActivityDetail>;
  submitSignUp: (
    payload: {
      id: number;
      college: string;
      form_value: Record<string, unknown>;
    },
    timeoutMs?: number,
  ) => Promise<SignUpSubmitResult>;
  syncServerTime?: () => Promise<unknown>;
  getProfile?: () => Promise<unknown>;
}

export interface SchedulerNotifier {
  notifyAll: (payload: {
    title: string;
    body: string;
    openUrl?: string;
  }) => Promise<{ desktopError?: string; emailError?: string }>;
}

export interface SchedulerOptions {
  api: SchedulerApi;
  notifier: SchedulerNotifier;
  getSettings: () => AppSettings;
  loadTasks: () => SignUpTask[];
  saveTasks: (tasks: SignUpTask[]) => void;
  loadLogs: () => TaskLog[];
  saveLogs: (logs: TaskLog[]) => void;
  onTasksUpdated?: (tasks: SignUpTask[]) => void;
  onLogAdded?: (log: TaskLog) => void;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export function parseActivityTimeMs(value: string | null | undefined): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const iso = trimmed.includes('T') ? trimmed : trimmed.replace(' ', 'T');
  const withTz = /([zZ]|[+-]\d{2}:\d{2})$/.test(iso) ? iso : `${iso}+08:00`;
  const ms = Date.parse(withTz);
  return Number.isNaN(ms) ? null : ms;
}

export class RegistrationScheduler {
  private tasks: SignUpTask[] = [];
  private logs: TaskLog[] = [];
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private activeRuns = new Set<string>();
  private keepAliveTimer: ReturnType<typeof setInterval> | null = null;
  private opts: SchedulerOptions;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly nowFn: () => number;

  constructor(opts: SchedulerOptions) {
    this.opts = opts;
    this.sleepFn = opts.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.nowFn = opts.now ?? (() => Date.now());
    this.tasks = opts.loadTasks().map((t) => {
      if (t.status === 'running') {
        return { ...t, status: t.mode === 'monitor' ? 'monitoring' : 'waiting' };
      }
      return t;
    });
    this.logs = opts.loadLogs();
  }

  start(): void {
    for (const task of this.tasks) {
      if (task.status === 'waiting' || task.status === 'monitoring') {
        this.scheduleTask(task.id);
      }
    }
    if (!this.keepAliveTimer && (this.opts.api.syncServerTime || this.opts.api.getProfile)) {
      this.keepAliveTimer = setInterval(() => {
        const hasActive = this.tasks.some((t) => t.status === 'waiting' || t.status === 'monitoring');
        if (!hasActive) return;
        if (this.opts.api.syncServerTime) {
          void this.opts.api.syncServerTime().catch(() => {});
        }
        if (this.opts.api.getProfile) {
          void this.opts.api.getProfile().catch(() => {});
        }
      }, 10 * 60 * 1000);
    }
  }

  stop(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    if (this.keepAliveTimer) {
      clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = null;
    }
  }

  getTasks(): SignUpTask[] {
    return this.tasks.map((t) => ({ ...t }));
  }

  getLogs(): TaskLog[] {
    return this.logs.map((l) => ({ ...l }));
  }

  clearLogs(): void {
    this.logs = [];
    this.opts.saveLogs(this.logs);
  }

  clearCompletedTasks(): number {
    const before = this.tasks.length;
    const toRemove = this.tasks.filter((t) => t.status === 'succeeded' || t.status === 'failed');
    for (const t of toRemove) {
      this.clearTaskTimer(t.id);
    }
    this.tasks = this.tasks.filter((t) => t.status !== 'succeeded' && t.status !== 'failed');
    const removedCount = before - this.tasks.length;
    if (removedCount > 0) {
      this.emitTasks();
      this.addLog('info', `已清理 ${removedCount} 个已结束任务`);
    }
    return removedCount;
  }

  private addLog(
    level: TaskLog['level'],
    message: string,
    task?: Pick<SignUpTask, 'id' | 'activityName'>,
  ): void {
    const entry: TaskLog = {
      id: crypto.randomUUID(),
      timestamp: new Date(this.opts.now ? this.opts.now() : Date.now()).toISOString(),
      level,
      taskId: task?.id,
      activityName: task?.activityName,
      message,
    };
    this.logs = [entry, ...this.logs].slice(0, 400);
    this.opts.saveLogs(this.logs);
    this.opts.onLogAdded?.(entry);
  }

  private emitTasks(): void {
    this.opts.saveTasks(this.tasks);
    this.opts.onTasksUpdated?.(this.getTasks());
  }

  private findTask(id: string): SignUpTask | undefined {
    return this.tasks.find((t) => t.id === id);
  }

  private clearTaskTimer(id: string): void {
    const timer = this.timers.get(id);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(id);
    }
  }

  createTask(input: CreateTaskInput): SignUpTask {
    const existing = this.tasks.find(
      (t) =>
        t.activityId === input.activityId &&
        t.status !== 'failed' &&
        t.status !== 'succeeded',
    );
    if (existing) {
      existing.mode = input.mode;
      existing.college = input.college;
      existing.customFormAnswers = { ...input.customFormAnswers };
      existing.rawFormDesign = input.rawFormDesign ?? existing.rawFormDesign;
      existing.needCaptcha = input.needCaptcha;
      existing.registrationStart = input.registrationStart;
      existing.registrationEnd = input.registrationEnd;
      existing.status = input.mode === 'monitor' ? 'monitoring' : 'waiting';
      existing.updatedAt = new Date().toISOString();
      this.emitTasks();
      this.addLog('info', `已更新活动任务（模式：${input.mode === 'scheduled' ? '定时开抢' : '满员捡漏'}）`, existing);
      this.scheduleTask(existing.id, input.triggerNow ? 0 : undefined);
      return { ...existing };
    }

    const urls = buildOfficialUrls(input.activityId);
    const nowIso = new Date().toISOString();
    const task: SignUpTask = {
      id: crypto.randomUUID(),
      activityId: input.activityId,
      activityName: input.activityName,
      sponsor: input.sponsor,
      address: input.address,
      method: input.method,
      mode: input.mode,
      status: input.mode === 'monitor' ? 'monitoring' : 'waiting',
      registrationStart: input.registrationStart,
      registrationEnd: input.registrationEnd,
      activityStart: input.activityStart,
      needCaptcha: input.needCaptcha,
      college: input.college,
      customFormAnswers: { ...input.customFormAnswers },
      rawFormDesign: input.rawFormDesign,
      officialDetailUrl: urls.officialDetailUrl,
      officialSignUpUrl: urls.officialSignUpUrl,
      attempts: 0,
      pollCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    this.tasks.unshift(task);
    this.emitTasks();
    this.addLog(
      'info',
      `已加入任务队列（${input.mode === 'scheduled' ? '定时开抢' : '满员捡漏'}${input.needCaptcha ? '，注意：该活动需手动验证码' : ''}）`,
      task,
    );
    this.scheduleTask(task.id, input.triggerNow ? 0 : undefined);
    return { ...task };
  }

  updateTask(
    id: string,
    patch: Partial<Pick<SignUpTask, 'mode' | 'status' | 'college' | 'customFormAnswers'>>,
  ): SignUpTask | null {
    const task = this.findTask(id);
    if (!task) return null;
    if (patch.mode) task.mode = patch.mode;
    if (patch.status) task.status = patch.status;
    if (patch.college !== undefined) task.college = patch.college;
    if (patch.customFormAnswers) task.customFormAnswers = { ...patch.customFormAnswers };
    task.updatedAt = new Date().toISOString();
    this.emitTasks();
    if (task.status === 'waiting' || task.status === 'monitoring') {
      this.scheduleTask(task.id);
    } else if (task.status === 'paused') {
      this.clearTaskTimer(task.id);
    }
    return { ...task };
  }

  removeTask(id: string): boolean {
    const idx = this.tasks.findIndex((t) => t.id === id);
    if (idx === -1) return false;
    this.clearTaskTimer(id);
    const [removed] = this.tasks.splice(idx, 1);
    this.emitTasks();
    this.addLog('info', '已从任务队列移除', removed);
    return true;
  }

  pauseTask(id: string): SignUpTask | null {
    const task = this.findTask(id);
    if (!task) return null;
    this.clearTaskTimer(id);
    task.status = 'paused';
    task.lastMessage = '已暂停';
    task.updatedAt = new Date().toISOString();
    this.emitTasks();
    this.addLog('info', '任务已暂停', task);
    return { ...task };
  }

  resumeTask(id: string): SignUpTask | null {
    const task = this.findTask(id);
    if (!task) return null;
    task.status = task.mode === 'monitor' ? 'monitoring' : 'waiting';
    task.lastMessage = '已恢复调度';
    task.updatedAt = new Date().toISOString();
    this.emitTasks();
    this.addLog('info', '任务已恢复', task);
    this.scheduleTask(task.id);
    return { ...task };
  }

  async triggerNow(id: string): Promise<void> {
    const task = this.findTask(id);
    if (!task) return;
    this.clearTaskTimer(id);
    await this.executeTask(id, { manualTrigger: true });
  }

  scheduleTask(id: string, forcedDelayMs?: number): void {
    this.clearTaskTimer(id);
    const task = this.findTask(id);
    if (!task) return;
    if (task.status === 'paused' || task.status === 'succeeded' || task.status === 'failed' || task.status === 'manual_required') {
      return;
    }

    const settings = this.opts.getSettings();
    let delayMs: number;
    let shouldSyncBeforeFinal = false;

    if (forcedDelayMs !== undefined) {
      delayMs = Math.max(0, forcedDelayMs);
    } else if (task.mode === 'monitor') {
      delayMs = Math.max(5000, settings.timing.monitorPollIntervalSec * 1000);
    } else {
      const startMs = parseActivityTimeMs(task.registrationStart);
      if (startMs === null) {
        delayMs = 0;
      } else {
        const targetStartMs = startMs + settings.timing.scheduledLaunchOffsetMs;
        const serverNow = this.opts.api.getServerNowMs();
        const diff = targetStartMs - serverNow;
        if (diff <= 0) {
          delayMs = 0;
        } else if (diff > settings.timing.scheduledPreWakeMs) {
          // Wake up slightly before registration start (cap single setTimeout to 6h for safety)
          delayMs = Math.min(diff - settings.timing.scheduledPreWakeMs, 6 * 3600 * 1000);
          shouldSyncBeforeFinal = delayMs === diff - settings.timing.scheduledPreWakeMs;
        } else {
          // Final countdown to exact target start time (with launch offset)
          delayMs = Math.max(0, diff);
        }
      }
    }

    const timer = setTimeout(() => {
      this.timers.delete(id);
      const current = this.findTask(id);
      if (!current || current.status === 'paused' || current.status === 'succeeded' || current.status === 'failed' || current.status === 'manual_required') {
        return;
      }

      if (current.mode === 'scheduled' && forcedDelayMs === undefined) {
        const launch = async () => {
          if (shouldSyncBeforeFinal && this.opts.api.syncServerTime) {
            try {
              await this.opts.api.syncServerTime();
            } catch {
              // proceed even if pre-rush sync fails
            }
          }
          const latest = this.findTask(id);
          if (!latest || latest.status === 'paused' || latest.status === 'succeeded' || latest.status === 'failed' || latest.status === 'manual_required') {
            return;
          }
          const startMs = parseActivityTimeMs(latest.registrationStart);
          const latestOffset = this.opts.getSettings().timing.scheduledLaunchOffsetMs;
          const remaining =
            startMs !== null ? startMs + latestOffset - this.opts.api.getServerNowMs() : 0;
          if (remaining > 50) {
            // Re-arm tighter timer until exact target start time
            this.scheduleTask(id);
            return;
          }
          void this.executeTask(id);
        };
        void launch();
        return;
      }

      void this.executeTask(id);
    }, delayMs);

    this.timers.set(id, timer);
  }

  private async notify(title: string, body: string, openUrl?: string) {
    try {
      const res = await this.opts.notifier.notifyAll({ title, body, openUrl });
      if (res.emailError) {
        this.addLog('warn', `邮件通知发送失败：${res.emailError}`);
      }
      if (res.desktopError) {
        this.addLog('warn', `桌面通知发送失败：${res.desktopError}`);
      }
    } catch (err) {
      this.addLog('warn', `通知发送异常：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async executeTask(id: string, options: { manualTrigger?: boolean } = {}): Promise<void> {
    if (this.activeRuns.has(id)) return;
    const task = this.findTask(id);
    if (!task) return;

    this.activeRuns.add(id);
    try {
      const settings = this.opts.getSettings();
      const isMonitor = task.mode === 'monitor';
      const retryIntervalMs = isMonitor
        ? settings.timing.monitorRetryIntervalMs
        : settings.timing.scheduledRetryIntervalMs;
      const maxRetries = isMonitor
        ? settings.timing.monitorMaxRetries
        : settings.timing.scheduledMaxRetries;

      // Refresh activity detail to verify quota & captcha state.
      // In scheduled rush mode (when we already cached form & captcha state), skip the extra pre-submit GET
      // to reduce latency and avoid getting stuck on a stalled detail endpoint during peak traffic.
      task.lastCheckedAt = new Date(this.nowFn()).toISOString();
      if (isMonitor) {
        task.pollCount += 1;
      }

      let detail: ActivityDetail | null = null;
      const shouldCheckDetail = isMonitor || task.needCaptcha;
      if (shouldCheckDetail) {
        try {
          detail = await this.opts.api.getActivityDetail(task.activityId);
          task.needCaptcha = detail.needCaptcha;
          if (detail.rawFormDesign) {
            task.rawFormDesign = detail.rawFormDesign;
          }
          if (detail.inSignedUp) {
            task.status = 'succeeded';
            task.lastMessage = '检测到已在平台报名成功';
            task.updatedAt = new Date(this.nowFn()).toISOString();
            this.emitTasks();
            this.addLog('success', '检测到该活动已成功报名，任务结束', task);
            await this.notify('活动已报名', `「${task.activityName}」已在平台报名成功。`, task.officialDetailUrl);
            return;
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          this.addLog('warn', `获取活动最新详情失败，将继续尝试：${msg}`, task);
        }
      }

      // Check registration CAPTCHA requirement — never bypass!
      if (task.needCaptcha || detail?.needCaptcha) {
        const hasQuota =
          !detail || detail.personNum === 0 || detail.signedUpNum < detail.personNum;
        if (isMonitor && !options.manualTrigger && !hasQuota) {
          task.status = 'monitoring';
          task.lastMessage = `监控中（${detail?.signedUpNum}/${detail?.personNum} 已满，有余票时将提醒您手动验证）`;
          task.updatedAt = new Date(this.nowFn()).toISOString();
          this.emitTasks();
          this.scheduleTask(id);
          return;
        }

        task.status = 'manual_required';
        task.lastMessage = isMonitor
          ? '检测到余票，但该活动需手动完成滑块验证，请立即点击「打开官方报名页」'
          : '已到报名时间，但该活动需手动完成滑块验证，请立即点击「打开官方报名页」';
        task.updatedAt = new Date(this.nowFn()).toISOString();
        this.emitTasks();
        this.addLog('warn', task.lastMessage, task);
        await this.notify(
          `需要手动验证报名：${task.activityName}`,
          task.lastMessage,
          task.officialSignUpUrl,
        );
        return;
      }

      // In monitor mode, check whether quota is available before submitting
      if (isMonitor && !options.manualTrigger && detail && detail.personNum > 0 && detail.signedUpNum >= detail.personNum) {
        task.status = 'monitoring';
        task.lastMessage = `第 ${task.pollCount} 次检查：名额已满（${detail.signedUpNum}/${detail.personNum}），${settings.timing.monitorPollIntervalSec}s 后继续`;
        task.updatedAt = new Date(this.nowFn()).toISOString();
        this.emitTasks();
        this.scheduleTask(id);
        return;
      }

      // Begin submission loop with mode-specific retry interval, max retries,
      // rate-limit cooldown, and persistent stall resilience for scheduled rush.
      const maxDurationMin = settings.timing.scheduledMaxDurationMin;
      const requestTimeoutMs = settings.timing.requestTimeoutMs;
      const rushDeadlineMs = this.nowFn() + maxDurationMin * 60_000;

      task.status = 'running';
      task.lastMessage = isMonitor
        ? `发现余票，正在尝试报名（重试间隔 ${retryIntervalMs}ms，最多 ${maxRetries} 次）`
        : `正在开抢直连提交（间隔 ${retryIntervalMs}ms，业务重试 ${maxRetries} 次，抗卡死最长 ${maxDurationMin} 分钟，超时切断 ${requestTimeoutMs}ms）`;
      task.updatedAt = new Date(this.nowFn()).toISOString();
      this.emitTasks();
      this.addLog('info', task.lastMessage, task);

      const formValue = buildFormValue(
        task.rawFormDesign,
        settings.profileTemplate,
        task.customFormAnswers,
      );
      const college = task.college || settings.profileTemplate.college || '';

      let businessFailures = 0;
      let consecutiveOverload = 0;

      while (true) {
        const current = this.findTask(id);
        if (!current || current.status === 'paused') return;

        if (!isMonitor && this.nowFn() >= rushDeadlineMs) {
          this.addLog('warn', `已达到最长持续抢报时长（${maxDurationMin} 分钟），结束本轮冲刺`, current);
          break;
        }

        current.attempts += 1;
        current.lastAttemptAt = new Date(this.nowFn()).toISOString();

        const res = await this.opts.api.submitSignUp(
          {
            id: current.activityId,
            college,
            form_value: formValue,
          },
          requestTimeoutMs,
        );

        if (res.ok || res.alreadySignedUp) {
          current.status = 'succeeded';
          current.lastMessage = res.alreadySignedUp ? '已报名成功（无需重复报名）' : res.message || '报名成功';
          current.updatedAt = new Date(this.nowFn()).toISOString();
          this.emitTasks();
          this.addLog('success', `${current.lastMessage}（累计第 ${current.attempts} 次尝试）`, current);
          await this.notify(
            `报名成功：${current.activityName}`,
            `「${current.activityName}」${current.lastMessage}。`,
            current.officialDetailUrl,
          );
          return;
        }

        if (res.authExpired) {
          current.status = 'paused';
          current.lastMessage = 'jAccount 登录态已过期，请重新登录后恢复任务';
          current.updatedAt = new Date(this.nowFn()).toISOString();
          this.emitTasks();
          this.addLog('error', current.lastMessage, current);
          await this.notify('登录已过期', current.lastMessage);
          return;
        }

        if (res.needCaptcha) {
          current.needCaptcha = true;
          current.status = 'manual_required';
          current.lastMessage = '服务端要求完成滑块验证，请打开官方报名页手动提交';
          current.updatedAt = new Date(this.nowFn()).toISOString();
          this.emitTasks();
          this.addLog('warn', current.lastMessage, current);
          await this.notify(
            `需要手动验证报名：${current.activityName}`,
            current.lastMessage,
            current.officialSignUpUrl,
          );
          return;
        }

        if (res.ended) {
          current.status = 'failed';
          current.lastMessage = `报名已结束：${res.message}`;
          current.updatedAt = new Date(this.nowFn()).toISOString();
          this.emitTasks();
          this.addLog('error', current.lastMessage, current);
          await this.notify(`报名失败：${current.activityName}`, current.lastMessage, current.officialDetailUrl);
          return;
        }

        if (res.quotaFull && isMonitor) {
          current.status = 'monitoring';
          current.lastMessage = `名额已被抢完（${res.message}），${settings.timing.monitorPollIntervalSec}s 后继续捡漏`;
          current.updatedAt = new Date(this.nowFn()).toISOString();
          this.emitTasks();
          this.addLog('info', current.lastMessage, current);
          this.scheduleTask(id);
          return;
        }

        // Smart rate-limit handling: respect server cooldown without burning business retry count
        if (res.rateLimited) {
          consecutiveOverload = 0;
          const waitSec = Math.max(1, res.retryAfterSec ?? 15);
          const waitMs = Math.round((waitSec + 0.5) * 1000);
          if (isMonitor) {
            current.status = 'monitoring';
            current.lastMessage = `触发服务端限流（${res.message}），等待 ${waitSec + 0.5}s 后继续监控`;
            current.updatedAt = new Date(this.nowFn()).toISOString();
            this.emitTasks();
            this.addLog('warn', current.lastMessage, current);
            this.scheduleTask(id, Math.max(waitMs, settings.timing.monitorPollIntervalSec * 1000));
            return;
          }

          const remainMs = rushDeadlineMs - this.nowFn();
          if (remainMs <= 0) break;
          const remainMin = Math.max(1, Math.ceil(remainMs / 60_000));
          current.lastMessage = `触发服务端限流，等待 ${waitSec} 秒后自动重试（剩余持续时长约 ${remainMin} 分钟）`;
          current.updatedAt = new Date(this.nowFn()).toISOString();
          this.emitTasks();
          this.addLog('warn', current.lastMessage, current);
          await this.sleepFn(Math.min(waitMs, remainMs));
          continue;
        }

        // Server overload / timeout handling: persist within max duration with adaptive backoff
        if (res.retryableNetworkError && !isMonitor) {
          consecutiveOverload += 1;

          // Every 5 consecutive timeouts/5xx, silently verify whether registration actually succeeded
          if (consecutiveOverload % 5 === 0) {
            try {
              const check = await this.opts.api.getActivityDetail(current.activityId);
              if (check.inSignedUp) {
                current.status = 'succeeded';
                current.lastMessage = '服务器超时期间已确认报名成功！';
                current.updatedAt = new Date(this.nowFn()).toISOString();
                this.emitTasks();
                this.addLog('success', current.lastMessage, current);
                await this.notify(
                  `报名成功：${current.activityName}`,
                  `「${current.activityName}」${current.lastMessage}`,
                  current.officialDetailUrl,
                );
                return;
              }
            } catch {
              // ignore verification error while server is stalled
            }
          }

          const remainMs = rushDeadlineMs - this.nowFn();
          if (remainMs <= 0) break;
          const remainMin = Math.max(1, Math.ceil(remainMs / 60_000));
          const delayMs =
            consecutiveOverload <= 3
              ? retryIntervalMs
              : Math.min(4000, Math.max(2000, retryIntervalMs * 2)) + Math.floor(Math.random() * 600);
          current.lastMessage = `服务器拥堵/超时（连续第 ${consecutiveOverload} 次）：${res.message}，${(delayMs / 1000).toFixed(1)}s 后重试（剩余约 ${remainMin} 分钟）`;
          current.updatedAt = new Date(this.nowFn()).toISOString();
          this.emitTasks();
          this.addLog('warn', current.lastMessage, current);
          await this.sleepFn(Math.min(delayMs, remainMs));
          continue;
        }

        // Normal business failure
        consecutiveOverload = 0;
        businessFailures += 1;
        current.lastMessage = `第 ${businessFailures}/${maxRetries} 次失败：${res.message}`;
        current.updatedAt = new Date(this.nowFn()).toISOString();
        this.emitTasks();
        this.addLog('warn', current.lastMessage, current);

        if (businessFailures >= maxRetries) {
          break;
        }
        await this.sleepFn(retryIntervalMs);
      }

      // Retries exhausted
      const finalTask = this.findTask(id);
      if (!finalTask || finalTask.status === 'paused') return;

      if (!isMonitor && settings.timing.fallbackToMonitor) {
        finalTask.mode = 'monitor';
        finalTask.status = 'monitoring';
        finalTask.lastMessage = `开抢连续 ${maxRetries} 次未成功，已自动转入满员捡漏模式（每 ${settings.timing.monitorPollIntervalSec}s 检查）`;
        finalTask.updatedAt = new Date().toISOString();
        this.emitTasks();
        this.addLog('info', finalTask.lastMessage, finalTask);
        this.scheduleTask(id);
        return;
      }

      if (isMonitor) {
        finalTask.status = 'monitoring';
        finalTask.lastMessage = `本轮重试 ${maxRetries} 次未成功，${settings.timing.monitorPollIntervalSec}s 后继续监控`;
        finalTask.updatedAt = new Date().toISOString();
        this.emitTasks();
        this.scheduleTask(id);
        return;
      }

      finalTask.status = 'failed';
      finalTask.lastMessage = `连续重试 ${maxRetries} 次仍未成功，请检查报名条件或手动报名`;
      finalTask.updatedAt = new Date().toISOString();
      this.emitTasks();
      this.addLog('error', finalTask.lastMessage, finalTask);
      await this.notify(`报名未成功：${finalTask.activityName}`, finalTask.lastMessage, finalTask.officialDetailUrl);
    } finally {
      this.activeRuns.delete(id);
    }
  }
}
