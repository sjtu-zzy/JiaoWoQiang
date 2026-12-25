export interface UserProfile {
  account: string;
  name?: string;
  studentId?: string;
  college?: string;
  email?: string;
  phone?: string;
  raw?: Record<string, unknown>;
}

export interface AuthState {
  authenticated: boolean;
  user: UserProfile | null;
  tokenExpiresHint?: string;
}

export interface LoginSessionInfo {
  uuid: string;
  captchaImageDataUrl: string;
  qrImageDataUrl: string;
  hasQr: boolean;
}

export type QrLoginStatus =
  | { state: 'waiting'; message?: string; qrImageDataUrl?: string }
  | { state: 'scanned'; message?: string }
  | { state: 'confirmed'; message?: string }
  | { state: 'expired'; message?: string }
  | { state: 'error'; message: string }
  | { state: 'success'; auth: AuthState };

export interface TimingSettings {
  // 定时开抢（间隔更短，用于开抢瞬间精准重试）
  scheduledRetryIntervalMs: number;
  scheduledMaxRetries: number;
  scheduledPreWakeMs: number;
  scheduledLaunchOffsetMs: number;
  scheduledMaxDurationMin: number;
  requestTimeoutMs: number;
  fallbackToMonitor: boolean;

  // 满员捡漏（独立间隔，避免触发风控）
  monitorPollIntervalSec: number;
  monitorRetryIntervalMs: number;
  monitorMaxRetries: number;
}

export interface NotificationSettings {
  desktopEnabled: boolean;
  emailEnabled: boolean;
  recipientEmail: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPass: string;
}

export interface ProfileTemplate {
  name: string;
  studentId: string;
  college: string;
  phone: string;
  email: string;
  wechat: string;
  remark: string;
}

export interface AppSettings {
  timing: TimingSettings;
  notification: NotificationSettings;
  profileTemplate: ProfileTemplate;
  minimizeToTray: boolean;
}

export interface ActivityCategory {
  id: number;
  name: string;
}

export interface ActivitySummary {
  id: number;
  name: string;
  img?: string;
  imgDataUrl?: string;
  sponsor?: string;
  method?: string;
  signedUpNum: number;
  personNum: number; // 0 means unlimited or unspecified
  registrationTime: [string, string] | null;
  activityTime: [string, string] | null;
  address?: string;
  presenter?: string;
  categoryId?: number;
  categoryName?: string;
  public?: number | boolean;
  isExternal?: boolean;
  raw?: Record<string, unknown>;
}

export interface ActivityListParams {
  page?: number;
  perPage?: number;
  categoryId?: number | null;
  statusFilter?: 'all' | 'open' | 'upcoming';
  keyword?: string;
  sortBy?: 'time_desc' | 'time_signup' | 'quota';
  canApplyWithQuota?: boolean;
}

export interface ActivityListResult {
  items: ActivitySummary[];
  total: number;
  page: number;
  perPage: number;
}

export interface FormFieldDescriptor {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'select' | 'radio' | 'checkbox' | 'number' | 'phone' | 'email';
  required: boolean;
  placeholder?: string;
  defaultValue?: string;
  options?: Array<{ label: string; value: string }>;
  raw?: Record<string, unknown>;
}

export interface ActivityDetail {
  id: number;
  name: string;
  sponsor?: string;
  presenter?: string;
  presenterBio?: string;
  address?: string;
  introduction?: string;
  img?: string;
  startTime?: string;
  endTime?: string;
  registrationStart?: string;
  registrationEnd?: string;
  method?: string;
  personNum: number;
  signedUpNum: number;
  inSignedUp: boolean;
  inCollection: boolean;
  inCalendar: boolean;
  cancelSignUp: boolean;
  needSignIn: boolean;
  signUpUrl?: string;
  needCaptcha: boolean;
  formDesign: FormFieldDescriptor[];
  rawFormDesign: unknown;
  officialDetailUrl: string;
  officialSignUpUrl: string;
  raw?: Record<string, unknown>;
}

export type TaskMode = 'scheduled' | 'monitor';

export type TaskStatus =
  | 'waiting'
  | 'running'
  | 'monitoring'
  | 'succeeded'
  | 'failed'
  | 'manual_required'
  | 'paused';

export interface SignUpTask {
  id: string;
  activityId: number;
  activityName: string;
  sponsor?: string;
  address?: string;
  method?: string;
  mode: TaskMode;
  status: TaskStatus;
  registrationStart: string | null;
  registrationEnd: string | null;
  activityStart: string | null;
  needCaptcha: boolean;
  college: string;
  customFormAnswers: Record<string, string>;
  rawFormDesign?: unknown;
  officialSignUpUrl: string;
  officialDetailUrl: string;
  attempts: number;
  pollCount: number;
  lastCheckedAt?: string;
  lastAttemptAt?: string;
  lastMessage?: string;
  createdAt: string;
  updatedAt: string;
  autoTriggerImmediately?: boolean;
}

export interface TaskLog {
  id: string;
  timestamp: string;
  level: 'info' | 'success' | 'warn' | 'error';
  taskId?: string;
  activityName?: string;
  message: string;
}

export interface SignedUpActivity {
  id: number;
  signUpId?: number;
  name: string;
  sponsor?: string;
  address?: string;
  startTime?: string;
  endTime?: string;
  status: string;
  cancelAllowed?: boolean;
  officialDetailUrl: string;
  raw?: Record<string, unknown>;
}

export interface ServerTimeState {
  offsetMs: number; // serverNow - localNow
  lastSyncedAt: string;
  rttMs: number;
}

export interface CreateTaskInput {
  activityId: number;
  activityName: string;
  sponsor?: string;
  address?: string;
  method?: string;
  mode: TaskMode;
  registrationStart: string | null;
  registrationEnd: string | null;
  activityStart: string | null;
  needCaptcha: boolean;
  college: string;
  customFormAnswers: Record<string, string>;
  rawFormDesign?: unknown;
  triggerNow?: boolean;
}

export interface IpcResult<T = void> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface JiaoWoQiangAPI {
  auth: {
    getState: () => Promise<AuthState>;
    initLoginSession: () => Promise<IpcResult<LoginSessionInfo>>;
    refreshCaptcha: () => Promise<IpcResult<string>>;
    refreshQrCode: () => Promise<IpcResult<boolean>>;
    loginWithPassword: (username: string, password: string, captcha: string) => Promise<IpcResult<AuthState>>;
    openWindowLogin: () => Promise<IpcResult<AuthState>>;
    logout: () => Promise<IpcResult>;
    onQrStatus: (cb: (status: QrLoginStatus) => void) => () => void;
    onAuthChanged: (cb: (state: AuthState) => void) => () => void;
  };
  activity: {
    list: (params: ActivityListParams) => Promise<IpcResult<ActivityListResult>>;
    detail: (id: number) => Promise<IpcResult<ActivityDetail>>;
    categories: () => Promise<IpcResult<ActivityCategory[]>>;
    colleges: () => Promise<IpcResult<string[]>>;
    signedUpList: (params?: { page?: number; perPage?: number; status?: string; query?: string }) => Promise<IpcResult<{ items: SignedUpActivity[]; total: number }>>;
    cancelSignUp: (id: number) => Promise<IpcResult>;
    syncServerTime: () => Promise<IpcResult<ServerTimeState>>;
    getServerTimeState: () => Promise<ServerTimeState>;
    getCoverImage: (imgId: string) => Promise<string | null>;
  };
  tasks: {
    list: () => Promise<SignUpTask[]>;
    logs: () => Promise<TaskLog[]>;
    create: (input: CreateTaskInput) => Promise<IpcResult<SignUpTask>>;
    update: (id: string, patch: Partial<Pick<SignUpTask, 'mode' | 'status' | 'college' | 'customFormAnswers'>>) => Promise<IpcResult<SignUpTask>>;
    remove: (id: string) => Promise<IpcResult>;
    triggerNow: (id: string) => Promise<IpcResult>;
    pause: (id: string) => Promise<IpcResult<SignUpTask>>;
    resume: (id: string) => Promise<IpcResult<SignUpTask>>;
    clearCompleted: () => Promise<IpcResult<number>>;
    clearLogs: () => Promise<IpcResult>;
    onTasksUpdated: (cb: (tasks: SignUpTask[]) => void) => () => void;
    onLogAdded: (cb: (log: TaskLog) => void) => () => void;
  };
  settings: {
    get: () => Promise<AppSettings>;
    save: (settings: AppSettings) => Promise<IpcResult<AppSettings>>;
    resetTiming: () => Promise<IpcResult<TimingSettings>>;
  };
  notify: {
    testDesktop: () => Promise<IpcResult>;
    testEmail: (override?: Partial<NotificationSettings>) => Promise<IpcResult>;
  };
  shell: {
    openExternal: (url: string) => Promise<IpcResult>;
  };
}

declare global {
  interface Window {
    jwq: JiaoWoQiangAPI;
  }
}
