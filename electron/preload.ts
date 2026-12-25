import { contextBridge, ipcRenderer } from 'electron';
import type {
  ActivityListParams,
  AppSettings,
  AuthState,
  CreateTaskInput,
  JiaoWoQiangAPI,
  NotificationSettings,
  QrLoginStatus,
  SignUpTask,
  TaskLog,
} from '../src/shared/types.ts';

const api: JiaoWoQiangAPI = {
  auth: {
    getState: () => ipcRenderer.invoke('auth:getState'),
    initLoginSession: () => ipcRenderer.invoke('auth:initLoginSession'),
    refreshCaptcha: () => ipcRenderer.invoke('auth:refreshCaptcha'),
    refreshQrCode: () => ipcRenderer.invoke('auth:refreshQrCode'),
    loginWithPassword: (username: string, password: string, captcha: string) =>
      ipcRenderer.invoke('auth:loginWithPassword', username, password, captcha),
    openWindowLogin: () => ipcRenderer.invoke('auth:openWindowLogin'),
    logout: () => ipcRenderer.invoke('auth:logout'),
    onQrStatus: (cb: (status: QrLoginStatus) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, status: QrLoginStatus) => cb(status);
      ipcRenderer.on('auth:qrStatus', listener);
      return () => ipcRenderer.removeListener('auth:qrStatus', listener);
    },
    onAuthChanged: (cb: (state: AuthState) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, state: AuthState) => cb(state);
      ipcRenderer.on('auth:changed', listener);
      return () => ipcRenderer.removeListener('auth:changed', listener);
    },
  },
  activity: {
    list: (params: ActivityListParams) => ipcRenderer.invoke('activity:list', params),
    detail: (id: number) => ipcRenderer.invoke('activity:detail', id),
    categories: () => ipcRenderer.invoke('activity:categories'),
    colleges: () => ipcRenderer.invoke('activity:colleges'),
    signedUpList: (params) => ipcRenderer.invoke('activity:signedUpList', params),
    cancelSignUp: (id: number) => ipcRenderer.invoke('activity:cancelSignUp', id),
    syncServerTime: () => ipcRenderer.invoke('activity:syncServerTime'),
    getServerTimeState: () => ipcRenderer.invoke('activity:getServerTimeState'),
    getCoverImage: (imgId: string) => ipcRenderer.invoke('activity:getCoverImage', imgId),
  },
  tasks: {
    list: () => ipcRenderer.invoke('tasks:list'),
    logs: () => ipcRenderer.invoke('tasks:logs'),
    create: (input: CreateTaskInput) => ipcRenderer.invoke('tasks:create', input),
    update: (id, patch) => ipcRenderer.invoke('tasks:update', id, patch),
    remove: (id: string) => ipcRenderer.invoke('tasks:remove', id),
    triggerNow: (id: string) => ipcRenderer.invoke('tasks:triggerNow', id),
    pause: (id: string) => ipcRenderer.invoke('tasks:pause', id),
    resume: (id: string) => ipcRenderer.invoke('tasks:resume', id),
    clearCompleted: () => ipcRenderer.invoke('tasks:clearCompleted'),
    clearLogs: () => ipcRenderer.invoke('tasks:clearLogs'),
    onTasksUpdated: (cb: (tasks: SignUpTask[]) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, tasks: SignUpTask[]) => cb(tasks);
      ipcRenderer.on('tasks:updated', listener);
      return () => ipcRenderer.removeListener('tasks:updated', listener);
    },
    onLogAdded: (cb: (log: TaskLog) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, log: TaskLog) => cb(log);
      ipcRenderer.on('tasks:logAdded', listener);
      return () => ipcRenderer.removeListener('tasks:logAdded', listener);
    },
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    save: (settings: AppSettings) => ipcRenderer.invoke('settings:save', settings),
    resetTiming: () => ipcRenderer.invoke('settings:resetTiming'),
  },
  notify: {
    testDesktop: () => ipcRenderer.invoke('notify:testDesktop'),
    testEmail: (override?: Partial<NotificationSettings>) =>
      ipcRenderer.invoke('notify:testEmail', override),
  },
  shell: {
    openExternal: (url: string) => ipcRenderer.invoke('shell:openExternal', url),
  },
};

contextBridge.exposeInMainWorld('jwq', api);
