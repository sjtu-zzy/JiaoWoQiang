import type { AppSettings, TimingSettings } from './types.ts';

export const TIMING_CONSTRAINTS = {
  scheduledRetryIntervalMs: { min: 300, max: 10000, step: 100 },
  scheduledMaxRetries: { min: 1, max: 50, step: 1 },
  scheduledPreWakeMs: { min: 500, max: 15000, step: 500 },
  scheduledLaunchOffsetMs: { min: 0, max: 3000, step: 50 },
  scheduledMaxDurationMin: { min: 1, max: 60, step: 1 },
  requestTimeoutMs: { min: 3000, max: 30000, step: 500 },
  monitorPollIntervalSec: { min: 5, max: 600, step: 5 },
  monitorRetryIntervalMs: { min: 500, max: 30000, step: 500 },
  monitorMaxRetries: { min: 1, max: 20, step: 1 },
} as const;

export const DEFAULT_TIMING_SETTINGS: TimingSettings = {
  scheduledRetryIntervalMs: 800,
  scheduledMaxRetries: 15,
  scheduledPreWakeMs: 3000,
  scheduledLaunchOffsetMs: 200,
  scheduledMaxDurationMin: 20,
  requestTimeoutMs: 8000,
  fallbackToMonitor: true,
  monitorPollIntervalSec: 30,
  monitorRetryIntervalMs: 2000,
  monitorMaxRetries: 5,
};

export const DEFAULT_SETTINGS: AppSettings = {
  timing: { ...DEFAULT_TIMING_SETTINGS },
  notification: {
    desktopEnabled: true,
    emailEnabled: false,
    recipientEmail: '',
    smtpHost: 'mail.sjtu.edu.cn',
    smtpPort: 465,
    smtpSecure: true,
    smtpUser: '',
    smtpPass: '',
  },
  profileTemplate: {
    name: '',
    studentId: '',
    college: '',
    phone: '',
    email: '',
    wechat: '',
    remark: '',
  },
  minimizeToTray: true,
};

export function deriveSjtuEmail(account: string): string {
  const cleaned = account.trim();
  if (!cleaned) return '';
  if (cleaned.includes('@')) return cleaned;
  return `${cleaned}@sjtu.edu.cn`;
}

export function clampTimingSettings(raw: Partial<TimingSettings>): TimingSettings {
  const clamp = (val: unknown, fallback: number, min: number, max: number) => {
    const n = typeof val === 'number' && Number.isFinite(val) ? Math.round(val) : fallback;
    return Math.min(max, Math.max(min, n));
  };

  return {
    scheduledRetryIntervalMs: clamp(
      raw.scheduledRetryIntervalMs,
      DEFAULT_TIMING_SETTINGS.scheduledRetryIntervalMs,
      TIMING_CONSTRAINTS.scheduledRetryIntervalMs.min,
      TIMING_CONSTRAINTS.scheduledRetryIntervalMs.max,
    ),
    scheduledMaxRetries: clamp(
      raw.scheduledMaxRetries,
      DEFAULT_TIMING_SETTINGS.scheduledMaxRetries,
      TIMING_CONSTRAINTS.scheduledMaxRetries.min,
      TIMING_CONSTRAINTS.scheduledMaxRetries.max,
    ),
    scheduledPreWakeMs: clamp(
      raw.scheduledPreWakeMs,
      DEFAULT_TIMING_SETTINGS.scheduledPreWakeMs,
      TIMING_CONSTRAINTS.scheduledPreWakeMs.min,
      TIMING_CONSTRAINTS.scheduledPreWakeMs.max,
    ),
    scheduledLaunchOffsetMs: clamp(
      raw.scheduledLaunchOffsetMs,
      DEFAULT_TIMING_SETTINGS.scheduledLaunchOffsetMs,
      TIMING_CONSTRAINTS.scheduledLaunchOffsetMs.min,
      TIMING_CONSTRAINTS.scheduledLaunchOffsetMs.max,
    ),
    scheduledMaxDurationMin: clamp(
      raw.scheduledMaxDurationMin,
      DEFAULT_TIMING_SETTINGS.scheduledMaxDurationMin,
      TIMING_CONSTRAINTS.scheduledMaxDurationMin.min,
      TIMING_CONSTRAINTS.scheduledMaxDurationMin.max,
    ),
    requestTimeoutMs: clamp(
      raw.requestTimeoutMs,
      DEFAULT_TIMING_SETTINGS.requestTimeoutMs,
      TIMING_CONSTRAINTS.requestTimeoutMs.min,
      TIMING_CONSTRAINTS.requestTimeoutMs.max,
    ),
    fallbackToMonitor:
      typeof raw.fallbackToMonitor === 'boolean'
        ? raw.fallbackToMonitor
        : DEFAULT_TIMING_SETTINGS.fallbackToMonitor,
    monitorPollIntervalSec: clamp(
      raw.monitorPollIntervalSec,
      DEFAULT_TIMING_SETTINGS.monitorPollIntervalSec,
      TIMING_CONSTRAINTS.monitorPollIntervalSec.min,
      TIMING_CONSTRAINTS.monitorPollIntervalSec.max,
    ),
    monitorRetryIntervalMs: clamp(
      raw.monitorRetryIntervalMs,
      DEFAULT_TIMING_SETTINGS.monitorRetryIntervalMs,
      TIMING_CONSTRAINTS.monitorRetryIntervalMs.min,
      TIMING_CONSTRAINTS.monitorRetryIntervalMs.max,
    ),
    monitorMaxRetries: clamp(
      raw.monitorMaxRetries,
      DEFAULT_TIMING_SETTINGS.monitorMaxRetries,
      TIMING_CONSTRAINTS.monitorMaxRetries.min,
      TIMING_CONSTRAINTS.monitorMaxRetries.max,
    ),
  };
}

export function applyDefaultEmailForAccount(
  settings: AppSettings,
  account: string,
): AppSettings {
  const sjtuEmail = deriveSjtuEmail(account);
  if (!sjtuEmail) return settings;

  return {
    ...settings,
    notification: {
      ...settings.notification,
      recipientEmail: settings.notification.recipientEmail.trim() || sjtuEmail,
      smtpUser: settings.notification.smtpUser.trim() || sjtuEmail,
    },
    profileTemplate: {
      ...settings.profileTemplate,
      email: settings.profileTemplate.email.trim() || sjtuEmail,
    },
  };
}
