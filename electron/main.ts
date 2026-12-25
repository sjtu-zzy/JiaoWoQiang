import { app, BrowserWindow, ipcMain, Menu, nativeImage, shell, Tray } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import {
  applyDefaultEmailForAccount,
  DEFAULT_TIMING_SETTINGS,
} from '../src/shared/defaults.ts';
import type {
  ActivityListParams,
  AppSettings,
  AuthState,
  CreateTaskInput,
  IpcResult,
  NotificationSettings,
  QrLoginStatus,
  SignUpTask,
  UserProfile,
} from '../src/shared/types.ts';
import { ActivityApiClient, ApiAuthError } from './activityApi.ts';
import { JAccountAuthService } from './jaccountAuth.ts';
import { NotificationService } from './notifier.ts';
import { RegistrationScheduler } from './scheduler.ts';
import { LocalStore } from './store.ts';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;

let store: LocalStore;
let apiClient: ActivityApiClient;
let authService: JAccountAuthService;
let notifier: NotificationService;
let scheduler: RegistrationScheduler;

let currentUser: UserProfile | null = null;

function resolveAsset(fileName: string): string {
  const candidates = [
    path.join(app.getAppPath(), 'assets', fileName),
    path.join(__dirname, '..', 'assets', fileName),
    path.join(process.cwd(), 'assets', fileName),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return candidates[0];
}

function sendToRenderer(channel: string, ...args: unknown[]) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, ...args);
  }
}

function getAuthState(): AuthState {
  return {
    authenticated: Boolean(apiClient.getToken() && currentUser),
    user: currentUser,
  };
}

function showAndFocusWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

async function applyAuthenticatedToken(token: string, fallbackAccount?: string): Promise<AuthState> {
  apiClient.setToken(token);
  let profile: UserProfile;
  try {
    profile = await apiClient.getProfile();
  } catch {
    profile = {
      account: fallbackAccount?.trim() || 'sjtu_user',
      email: fallbackAccount ? `${fallbackAccount.trim()}@sjtu.edu.cn` : undefined,
    };
  }
  if (!profile.account && fallbackAccount) {
    profile.account = fallbackAccount.trim();
  }
  currentUser = profile;
  store.saveSession(token, profile);

  // Auto-populate default recipient email (<jaccount>@sjtu.edu.cn) & profile template
  const updatedSettings = applyDefaultEmailForAccount(store.getSettings(), profile.account);
  if (profile.name && !updatedSettings.profileTemplate.name) {
    updatedSettings.profileTemplate.name = profile.name;
  }
  if (profile.studentId && !updatedSettings.profileTemplate.studentId) {
    updatedSettings.profileTemplate.studentId = profile.studentId;
  }
  if (profile.college && !updatedSettings.profileTemplate.college) {
    updatedSettings.profileTemplate.college = profile.college;
  }
  if (profile.phone && !updatedSettings.profileTemplate.phone) {
    updatedSettings.profileTemplate.phone = profile.phone;
  }
  store.saveSettings(updatedSettings);

  try {
    await apiClient.syncServerTime();
  } catch {
    // non-fatal
  }

  const state = getAuthState();
  sendToRenderer('auth:changed', state);
  return state;
}

function wrapError(err: unknown): IpcResult<never> {
  if (err instanceof ApiAuthError) {
    apiClient.setToken('');
    currentUser = null;
    store.clearSession();
    sendToRenderer('auth:changed', getAuthState());
  }
  return { ok: false, error: err instanceof Error ? err.message : String(err) };
}

function createWindow() {
  const iconPath = resolveAsset('icon.png');
  mainWindow = new BrowserWindow({
    width: 1220,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    title: '交我抢 - 第二课堂自动报名助手',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    backgroundColor: '#f8fafc',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void mainWindow.loadURL(devServerUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.on('close', (event) => {
    const settings = store.getSettings();
    if (!isQuitting && settings.minimizeToTray) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });
}

function createTray() {
  const trayIconPath = resolveAsset('tray.png');
  const icon = fs.existsSync(trayIconPath)
    ? nativeImage.createFromPath(trayIconPath)
    : nativeImage.createEmpty();

  tray = new Tray(icon);
  tray.setToolTip('交我抢 - 第二课堂自动报名助手');

  const menu = Menu.buildFromTemplate([
    { label: '显示主窗口', click: () => showAndFocusWindow() },
    { type: 'separator' },
    {
      label: '退出交我抢',
      click: () => {
        isQuitting = true;
        scheduler.stop();
        authService.cleanup();
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(menu);
  tray.on('double-click', () => showAndFocusWindow());
}

function registerIpc() {
  // Auth
  ipcMain.handle('auth:getState', async () => getAuthState());

  ipcMain.handle('auth:initLoginSession', async () => {
    try {
      const info = await authService.initLoginSession();
      return { ok: true, data: info };
    } catch (err) {
      return wrapError(err);
    }
  });

  ipcMain.handle('auth:refreshCaptcha', async () => {
    try {
      const dataUrl = await authService.refreshCaptcha();
      return { ok: true, data: dataUrl };
    } catch (err) {
      return wrapError(err);
    }
  });

  ipcMain.handle('auth:refreshQrCode', async () => {
    return { ok: true, data: authService.refreshQrCode() };
  });

  ipcMain.handle('auth:loginWithPassword', async (_e, username: string, password: string, captcha: string) => {
    try {
      const token = await authService.loginWithPassword(username, password, captcha);
      const state = await applyAuthenticatedToken(token, username);
      return { ok: true, data: state };
    } catch (err) {
      return wrapError(err);
    }
  });

  ipcMain.handle('auth:openWindowLogin', async () => {
    try {
      const token = await authService.openWindowLogin();
      const state = await applyAuthenticatedToken(token);
      return { ok: true, data: state };
    } catch (err) {
      return wrapError(err);
    }
  });

  ipcMain.handle('auth:logout', async () => {
    authService.cleanup();
    apiClient.setToken('');
    currentUser = null;
    store.clearSession();
    sendToRenderer('auth:changed', getAuthState());
    return { ok: true };
  });

  // Activity
  ipcMain.handle('activity:list', async (_e, params: ActivityListParams) => {
    try {
      const data = await apiClient.listActivities(params);
      return { ok: true, data };
    } catch (err) {
      return wrapError(err);
    }
  });

  ipcMain.handle('activity:detail', async (_e, id: number) => {
    try {
      const data = await apiClient.getActivityDetail(id);
      return { ok: true, data };
    } catch (err) {
      return wrapError(err);
    }
  });

  ipcMain.handle('activity:categories', async () => {
    try {
      const data = await apiClient.getCategories();
      return { ok: true, data };
    } catch (err) {
      return wrapError(err);
    }
  });

  ipcMain.handle('activity:colleges', async () => {
    try {
      const data = await apiClient.getColleges();
      return { ok: true, data };
    } catch (err) {
      return wrapError(err);
    }
  });

  ipcMain.handle('activity:signedUpList', async (_e, params?: { page?: number; perPage?: number; status?: string; query?: string }) => {
    try {
      const data = await apiClient.getSignedUpList(params);
      return { ok: true, data };
    } catch (err) {
      return wrapError(err);
    }
  });

  ipcMain.handle('activity:cancelSignUp', async (_e, id: number) => {
    try {
      await apiClient.cancelSignUp(id);
      return { ok: true };
    } catch (err) {
      return wrapError(err);
    }
  });

  ipcMain.handle('activity:syncServerTime', async () => {
    try {
      const data = await apiClient.syncServerTime();
      return { ok: true, data };
    } catch (err) {
      return wrapError(err);
    }
  });

  ipcMain.handle('activity:getServerTimeState', async () => apiClient.getServerTimeState());

  ipcMain.handle('activity:getCoverImage', async (_e, imgId: string) =>
    apiClient.getCoverImageDataUrl(imgId),
  );

  // Tasks
  ipcMain.handle('tasks:list', async () => scheduler.getTasks());
  ipcMain.handle('tasks:logs', async () => scheduler.getLogs());

  ipcMain.handle('tasks:create', async (_e, input: CreateTaskInput) => {
    try {
      const task = scheduler.createTask(input);
      return { ok: true, data: task };
    } catch (err) {
      return wrapError(err);
    }
  });

  ipcMain.handle(
    'tasks:update',
    async (_e, id: string, patch: Partial<Pick<SignUpTask, 'mode' | 'status' | 'college' | 'customFormAnswers'>>) => {
      const task = scheduler.updateTask(id, patch);
      return task ? { ok: true, data: task } : { ok: false, error: '未找到对应任务' };
    },
  );

  ipcMain.handle('tasks:remove', async (_e, id: string) => {
    const removed = scheduler.removeTask(id);
    return removed ? { ok: true } : { ok: false, error: '未找到对应任务' };
  });

  ipcMain.handle('tasks:triggerNow', async (_e, id: string) => {
    void scheduler.triggerNow(id);
    return { ok: true };
  });

  ipcMain.handle('tasks:pause', async (_e, id: string) => {
    const task = scheduler.pauseTask(id);
    return task ? { ok: true, data: task } : { ok: false, error: '未找到对应任务' };
  });

  ipcMain.handle('tasks:resume', async (_e, id: string) => {
    const task = scheduler.resumeTask(id);
    return task ? { ok: true, data: task } : { ok: false, error: '未找到对应任务' };
  });

  ipcMain.handle('tasks:clearCompleted', async () => {
    const count = scheduler.clearCompletedTasks();
    return { ok: true, data: count };
  });

  ipcMain.handle('tasks:clearLogs', async () => {
    scheduler.clearLogs();
    return { ok: true };
  });

  // Settings
  ipcMain.handle('settings:get', async () => store.getSettings());

  ipcMain.handle('settings:save', async (_e, settings: AppSettings) => {
    try {
      const saved = store.saveSettings(settings);
      apiClient.setRequestTimeoutMs(saved.timing.requestTimeoutMs);
      // Re-arm waiting/monitoring tasks to pick up updated intervals
      for (const t of scheduler.getTasks()) {
        if (t.status === 'waiting' || t.status === 'monitoring') {
          scheduler.scheduleTask(t.id);
        }
      }
      return { ok: true, data: saved };
    } catch (err) {
      return wrapError(err);
    }
  });

  ipcMain.handle('settings:resetTiming', async () => {
    const settings = store.getSettings();
    settings.timing = { ...DEFAULT_TIMING_SETTINGS };
    const saved = store.saveSettings(settings);
    apiClient.setRequestTimeoutMs(saved.timing.requestTimeoutMs);
    return { ok: true, data: saved.timing };
  });

  // Notifications
  ipcMain.handle('notify:testDesktop', async () => {
    return notifier.sendDesktop(
      {
        title: '交我抢 - 测试桌面通知',
        body: '如果您看到这条消息，说明 Windows 桌面弹窗通知已正常工作！',
      },
      true,
    );
  });

  ipcMain.handle('notify:testEmail', async (_e, override?: Partial<NotificationSettings>) => {
    return notifier.sendEmail(
      {
        title: '测试邮件通知',
        body: '如果您收到这封邮件，说明「交我抢」的 SMTP 邮件通知配置已成功！',
      },
      override,
      true,
    );
  });

  // Shell
  ipcMain.handle('shell:openExternal', async (_e, url: string) => {
    if (url && (url.startsWith('https://') || url.startsWith('http://'))) {
      await shell.openExternal(url);
      return { ok: true };
    }
    return { ok: false, error: '无效的链接地址' };
  });
}

const gotSingleLock = app.requestSingleInstanceLock();
if (!gotSingleLock) {
  app.quit();
} else {
  app.on('second-instance', () => showAndFocusWindow());

  void app.whenReady().then(async () => {
    app.setAppUserModelId('com.sjtu.jiaowoqiang');

    store = new LocalStore();
    apiClient = new ActivityApiClient();
    apiClient.setRequestTimeoutMs(store.getSettings().timing.requestTimeoutMs);
    notifier = new NotificationService(
      () => store.getSettings().notification,
      () => showAndFocusWindow(),
    );

    authService = new JAccountAuthService(
      (status: QrLoginStatus) => sendToRenderer('auth:qrStatus', status),
      async (token: string) => {
        const state = await applyAuthenticatedToken(token);
        sendToRenderer('auth:qrStatus', { state: 'success', auth: state });
      },
    );

    scheduler = new RegistrationScheduler({
      api: apiClient,
      notifier,
      getSettings: () => store.getSettings(),
      loadTasks: () => store.getTasks(),
      saveTasks: (tasks) => store.saveTasks(tasks),
      loadLogs: () => store.getLogs(),
      saveLogs: (logs) => store.saveLogs(logs),
      onTasksUpdated: (tasks) => sendToRenderer('tasks:updated', tasks),
      onLogAdded: (log) => sendToRenderer('tasks:logAdded', log),
    });

    // Restore saved session if present and valid
    const saved = store.getSession();
    if (saved?.token) {
      apiClient.setToken(saved.token);
      currentUser = saved.user;
      void apiClient
        .getProfile()
        .then(async (profile) => {
          currentUser = profile;
          store.saveSession(saved.token, profile);
          await apiClient.syncServerTime();
          sendToRenderer('auth:changed', getAuthState());
        })
        .catch(() => {
          apiClient.setToken('');
          currentUser = null;
          store.clearSession();
          sendToRenderer('auth:changed', getAuthState());
        });
    }

    registerIpc();
    createWindow();
    createTray();
    scheduler.start();

    app.on('before-quit', () => {
      isQuitting = true;
      scheduler.stop();
      authService.cleanup();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && !store?.getSettings().minimizeToTray) {
      app.quit();
    }
  });
}
