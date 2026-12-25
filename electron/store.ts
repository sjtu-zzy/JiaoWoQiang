import fs from 'node:fs';
import path from 'node:path';
import { app, safeStorage } from 'electron';
import {
  DEFAULT_SETTINGS,
  clampTimingSettings,
} from '../src/shared/defaults.ts';
import type {
  AppSettings,
  SignUpTask,
  TaskLog,
  UserProfile,
} from '../src/shared/types.ts';

interface StoredSession {
  tokenEncrypted?: string;
  tokenPlain?: string;
  user?: UserProfile;
  savedAt?: string;
}

interface StoredSettingsFile extends Omit<AppSettings, 'notification'> {
  notification: Omit<AppSettings['notification'], 'smtpPass'> & {
    smtpPassEncrypted?: string;
    smtpPassPlain?: string;
  };
}

function readJson<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
}

function encryptSecret(plain: string): { encrypted?: string; fallbackPlain?: string } {
  if (!plain) return {};
  try {
    if (safeStorage.isEncryptionAvailable()) {
      return { encrypted: safeStorage.encryptString(plain).toString('base64') };
    }
  } catch {
    // Fallback below if OS keyring is unavailable
  }
  return { fallbackPlain: plain };
}

function decryptSecret(encrypted?: string, fallbackPlain?: string): string {
  if (encrypted) {
    try {
      if (safeStorage.isEncryptionAvailable()) {
        return safeStorage.decryptString(Buffer.from(encrypted, 'base64'));
      }
    } catch {
      return '';
    }
  }
  return fallbackPlain ?? '';
}

export class LocalStore {
  private readonly dir: string;

  constructor(customDir?: string) {
    this.dir = customDir ?? path.join(app.getPath('userData'), 'data');
    fs.mkdirSync(this.dir, { recursive: true });
  }

  private get settingsPath() {
    return path.join(this.dir, 'settings.json');
  }

  private get tasksPath() {
    return path.join(this.dir, 'tasks.json');
  }

  private get logsPath() {
    return path.join(this.dir, 'logs.json');
  }

  private get sessionPath() {
    return path.join(this.dir, 'session.json');
  }

  getSettings(): AppSettings {
    const raw = readJson<Partial<StoredSettingsFile>>(this.settingsPath, {});
    const smtpPass = decryptSecret(
      raw.notification?.smtpPassEncrypted,
      raw.notification?.smtpPassPlain,
    );
    return {
      timing: clampTimingSettings(raw.timing ?? {}),
      notification: {
        ...DEFAULT_SETTINGS.notification,
        ...(raw.notification ?? {}),
        smtpPass,
      },
      profileTemplate: {
        ...DEFAULT_SETTINGS.profileTemplate,
        ...(raw.profileTemplate ?? {}),
      },
      minimizeToTray:
        typeof raw.minimizeToTray === 'boolean'
          ? raw.minimizeToTray
          : DEFAULT_SETTINGS.minimizeToTray,
    };
  }

  saveSettings(settings: AppSettings): AppSettings {
    const normalized: AppSettings = {
      timing: clampTimingSettings(settings.timing),
      notification: {
        desktopEnabled: Boolean(settings.notification.desktopEnabled),
        emailEnabled: Boolean(settings.notification.emailEnabled),
        recipientEmail: (settings.notification.recipientEmail ?? '').trim(),
        smtpHost: (settings.notification.smtpHost ?? 'mail.sjtu.edu.cn').trim(),
        smtpPort: Math.min(65535, Math.max(1, Number(settings.notification.smtpPort) || 465)),
        smtpSecure: Boolean(settings.notification.smtpSecure),
        smtpUser: (settings.notification.smtpUser ?? '').trim(),
        smtpPass: settings.notification.smtpPass ?? '',
      },
      profileTemplate: {
        name: (settings.profileTemplate.name ?? '').trim(),
        studentId: (settings.profileTemplate.studentId ?? '').trim(),
        college: (settings.profileTemplate.college ?? '').trim(),
        phone: (settings.profileTemplate.phone ?? '').trim(),
        email: (settings.profileTemplate.email ?? '').trim(),
        wechat: (settings.profileTemplate.wechat ?? '').trim(),
        remark: (settings.profileTemplate.remark ?? '').trim(),
      },
      minimizeToTray: Boolean(settings.minimizeToTray),
    };

    const { encrypted, fallbackPlain } = encryptSecret(normalized.notification.smtpPass);
    const { smtpPass: _omit, ...restNotification } = normalized.notification;

    const toStore: StoredSettingsFile = {
      ...normalized,
      notification: {
        ...restNotification,
        ...(encrypted ? { smtpPassEncrypted: encrypted } : {}),
        ...(fallbackPlain ? { smtpPassPlain: fallbackPlain } : {}),
      },
    };
    writeJson(this.settingsPath, toStore);
    return normalized;
  }

  getTasks(): SignUpTask[] {
    return readJson<SignUpTask[]>(this.tasksPath, []);
  }

  saveTasks(tasks: SignUpTask[]): void {
    writeJson(this.tasksPath, tasks);
  }

  getLogs(): TaskLog[] {
    return readJson<TaskLog[]>(this.logsPath, []);
  }

  saveLogs(logs: TaskLog[]): void {
    writeJson(this.logsPath, logs.slice(0, 400));
  }

  getSession(): { token: string; user: UserProfile | null } | null {
    const raw = readJson<StoredSession | null>(this.sessionPath, null);
    if (!raw) return null;
    const token = decryptSecret(raw.tokenEncrypted, raw.tokenPlain);
    if (!token) return null;
    return { token, user: raw.user ?? null };
  }

  saveSession(token: string, user: UserProfile | null): void {
    const { encrypted, fallbackPlain } = encryptSecret(token);
    const stored: StoredSession = {
      ...(encrypted ? { tokenEncrypted: encrypted } : {}),
      ...(fallbackPlain ? { tokenPlain: fallbackPlain } : {}),
      user: user ?? undefined,
      savedAt: new Date().toISOString(),
    };
    writeJson(this.sessionPath, stored);
  }

  clearSession(): void {
    try {
      if (fs.existsSync(this.sessionPath)) {
        fs.unlinkSync(this.sessionPath);
      }
    } catch {
      // ignore
    }
  }
}
