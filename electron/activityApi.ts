import type {
  ActivityCategory,
  ActivityDetail,
  ActivityListParams,
  ActivityListResult,
  ActivitySummary,
  ServerTimeState,
  SignedUpActivity,
  UserProfile,
} from '../src/shared/types.ts';
import { deriveSjtuEmail } from '../src/shared/defaults.ts';
import { parseFormDesign } from './formFiller.ts';

export const ACTIVITY_BASE_URL = 'https://activity.sjtu.edu.cn';
export const DEKT_ACTIVITY_TYPE_ID = 2;

export function encodeActivityId(id: number): string {
  return Buffer.from(`"${id}"`, 'utf-8').toString('base64');
}

export function buildOfficialUrls(id: number) {
  const encoded = encodeURIComponent(encodeActivityId(id));
  return {
    officialDetailUrl: `${ACTIVITY_BASE_URL}/activity/detail/${encoded}?activity_path=/dekt`,
    officialSignUpUrl: `${ACTIVITY_BASE_URL}/activity/signUp/${encoded}?activity_path=/dekt`,
  };
}

export function extractDektCategories(rawData: unknown): ActivityCategory[] {
  if (!Array.isArray(rawData)) return [];

  const isEnabled = (item: Record<string, unknown>) =>
    item.status !== false && item.status !== 0 && item.status !== '0';

  const toCategory = (item: Record<string, unknown>): { cat: ActivityCategory; order: number } | null => {
    const id = Number(item.id);
    const name = String(item.label ?? item.name ?? item.title ?? '').trim();
    if (!Number.isFinite(id) || !name || !isEnabled(item)) return null;
    const order = Number(item.sort ?? item.order ?? 0);
    return { cat: { id, name }, order: Number.isFinite(order) ? order : 0 };
  };

  // Case 1: Official flat list encoded by hyphen-separated `index` strings (mirrors Kt() in index.*.js)
  const hasIndexField = rawData.some(
    (entry) =>
      entry &&
      typeof entry === 'object' &&
      typeof (entry as Record<string, unknown>).index === 'string' &&
      (entry as Record<string, unknown>).index !== '',
  );

  if (hasIndexField) {
    interface TreeNode extends Record<string, unknown> {
      children: TreeNode[];
    }
    const map: Record<string, TreeNode> = {};
    const roots: TreeNode[] = [];

    for (const entry of rawData) {
      if (!entry || typeof entry !== 'object') continue;
      const item = entry as Record<string, unknown>;
      if (typeof item.index !== 'string' || !item.index.trim()) continue;
      const idxStr = item.index.trim();
      const existingChildren = map[idxStr]?.children ?? [];
      const node: TreeNode = { ...item, children: existingChildren };
      map[idxStr] = node;

      const parts = idxStr.split('-');
      const pos = Number(parts[parts.length - 1]);
      if (parts.length === 1) {
        if (Number.isFinite(pos)) roots[pos] = node;
        else roots.push(node);
      } else {
        const parentKey = parts.slice(0, -1).join('-');
        if (!map[parentKey]) {
          map[parentKey] = { children: [] };
        }
        if (Number.isFinite(pos)) map[parentKey].children[pos] = node;
        else map[parentKey].children.push(node);
      }
    }

    const dektNode = Object.values(map).find(
      (node) => Number(node.id) === DEKT_ACTIVITY_TYPE_ID || node.path === 'dekt',
    );
    if (dektNode) {
      const children = dektNode.children.filter(Boolean);
      const mapped = children
        .map(toCategory)
        .filter((x): x is { cat: ActivityCategory; order: number } => x !== null)
        .map((x) => x.cat);
      if (mapped.length > 0) return mapped;
    }
  }

  // Case 2: nested tree node with id === 2 and children/categories
  const dektNode = rawData.find(
    (entry) =>
      entry &&
      typeof entry === 'object' &&
      Number((entry as Record<string, unknown>).id) === DEKT_ACTIVITY_TYPE_ID,
  ) as Record<string, unknown> | undefined;

  let candidates: unknown[] = [];
  if (dektNode && Array.isArray(dektNode.children) && dektNode.children.length > 0) {
    candidates = dektNode.children;
  } else if (dektNode && Array.isArray(dektNode.categories) && dektNode.categories.length > 0) {
    candidates = dektNode.categories;
  } else {
    // Case 3: flat list linked by parent_id / pid === 2
    candidates = rawData.filter((entry) => {
      if (!entry || typeof entry !== 'object') return false;
      const o = entry as Record<string, unknown>;
      const parentId = Number(o.parent_id ?? o.pid ?? o.parentId);
      return parentId === DEKT_ACTIVITY_TYPE_ID;
    });
  }

  return candidates
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map(toCategory)
    .filter((x): x is { cat: ActivityCategory; order: number } => x !== null)
    .sort((a, b) => a.order - b.order)
    .map((x) => x.cat);
}

export function parseRateLimitSeconds(message: string): number | null {
  const m =
    message.match(/请\s*(\d+)\s*秒后重试/) ||
    message.match(/(\d+)\s*秒后重试/) ||
    message.match(/retry\s*(?:after|in)\s*(\d+)\s*s/i);
  if (!m?.[1]) return null;
  const sec = Number(m[1]);
  return Number.isFinite(sec) && sec > 0 ? sec : null;
}

export function buildActivityListSearchParams(params: ActivityListParams = {}): URLSearchParams {
  const page = params.page ?? 1;
  const perPage = params.perPage ?? 9;
  const sp = new URLSearchParams();
  sp.set('page', String(page));
  sp.set('per_page', String(perPage));
  sp.set('activity_type_id', String(DEKT_ACTIVITY_TYPE_ID));

  if (params.statusFilter === 'open') {
    sp.set('status[0]', '2');
  } else if (params.statusFilter === 'upcoming') {
    sp.set('status[0]', '4');
  }

  if (params.sortBy === 'quota') {
    sp.set('can_apply_with_quota', 'true');
    sp.set('sign_up_num_sort', 'desc');
  } else {
    sp.set('can_apply_with_quota', params.canApplyWithQuota ? 'true' : 'false');
    if (params.sortBy === 'time_signup') {
      sp.set('time_sort', 'signUp');
    } else if (params.statusFilter === 'open') {
      sp.set('time_sort', 'signUp');
    } else if (params.statusFilter === 'upcoming') {
      sp.set('time_sort', 'asc');
    } else {
      sp.set('time_sort', 'desc');
    }
  }

  if (params.categoryId) {
    sp.set('activity_child_type_id[0]', String(params.categoryId));
  }

  if (params.keyword && params.keyword.trim()) {
    sp.set('query', params.keyword.trim());
  }

  return sp;
}

export class ApiAuthError extends Error {
  constructor(message = '登录已过期，请重新登录 jAccount') {
    super(message);
    this.name = 'ApiAuthError';
  }
}

export interface SignUpSubmitResult {
  ok: boolean;
  code?: number;
  message: string;
  needCaptcha?: boolean;
  quotaFull?: boolean;
  notStarted?: boolean;
  ended?: boolean;
  alreadySignedUp?: boolean;
  authExpired?: boolean;
  rateLimited?: boolean;
  retryAfterSec?: number;
  retryableNetworkError?: boolean;
  raw?: unknown;
}

export class ActivityApiClient {
  private token = '';
  private timeOffsetMs = 0;
  private lastSyncedAt = '';
  private lastRttMs = 0;
  private requestTimeoutMs = 8000;
  private coverCache = new Map<string, string>();

  setToken(token: string): void {
    this.token = token.trim();
  }

  setRequestTimeoutMs(ms: number): void {
    if (Number.isFinite(ms) && ms >= 1000) {
      this.requestTimeoutMs = Math.round(ms);
    }
  }

  getToken(): string {
    return this.token;
  }

  getServerNowMs(): number {
    return Date.now() + this.timeOffsetMs;
  }

  getServerTimeState(): ServerTimeState {
    return {
      offsetMs: this.timeOffsetMs,
      lastSyncedAt: this.lastSyncedAt,
      rttMs: this.lastRttMs,
    };
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = {
      Accept: 'application/json, text/plain, */*',
      'Accept-Language': 'zh',
      'Content-Type': 'application/json;charset=utf-8',
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Referer: `${ACTIVITY_BASE_URL}/dekt?locale=zh`,
    };
    if (this.token) {
      h.Authorization = `Bearer ${this.token}`;
      h.Cookie = `IMPSA-Token=${this.token}`;
    }
    return h;
  }

  private async requestJson<T = Record<string, unknown>>(
    path: string,
    init: RequestInit = {},
    timeoutMs?: number,
  ): Promise<{ status: number; json: T }> {
    const url = path.startsWith('http') ? path : `${ACTIVITY_BASE_URL}${path}`;
    const effectiveTimeout = timeoutMs ?? this.requestTimeoutMs;
    const res = await fetch(url, {
      ...init,
      signal: init.signal ?? AbortSignal.timeout(effectiveTimeout),
      headers: {
        ...this.headers(),
        ...(init.headers as Record<string, string> | undefined),
      },
    });

    if (res.status === 401) {
      throw new ApiAuthError();
    }

    const text = await res.text();
    let json: Record<string, unknown> = {};
    try {
      json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      const err = new Error(`接口返回非 JSON 内容 (HTTP ${res.status})`) as Error & { httpStatus?: number };
      err.httpStatus = res.status;
      throw err;
    }

    const bizCode = Number(json.code ?? json.status ?? res.status);
    if (bizCode === 401) {
      throw new ApiAuthError(String(json.msg ?? json.message ?? '登录已过期，请重新登录'));
    }

    return { status: res.status, json: json as T };
  }

  async syncServerTime(): Promise<ServerTimeState> {
    const t0 = Date.now();
    const { json } = await this.requestJson<Record<string, unknown>>('/api/v1/public/time');
    const t1 = Date.now();
    const rttMs = Math.max(0, t1 - t0);

    const payload = (json.data ?? json.time ?? json) as unknown;
    let serverMs: number | null = null;
    if (typeof payload === 'number') {
      serverMs = payload < 1e12 ? payload * 1000 : payload;
    } else if (typeof payload === 'string') {
      const asNum = Number(payload);
      if (Number.isFinite(asNum) && asNum > 1e9) {
        serverMs = asNum < 1e12 ? asNum * 1000 : asNum;
      } else {
        const parsed = Date.parse(payload.replace(' ', 'T') + (payload.includes('+') || payload.includes('Z') ? '' : '+08:00'));
        if (!Number.isNaN(parsed)) serverMs = parsed;
      }
    } else if (payload && typeof payload === 'object') {
      const obj = payload as Record<string, unknown>;
      const candidate = obj.time ?? obj.timestamp ?? obj.now ?? obj.server_time;
      if (typeof candidate === 'number') {
        serverMs = candidate < 1e12 ? candidate * 1000 : candidate;
      } else if (typeof candidate === 'string') {
        const parsed = Date.parse(candidate.replace(' ', 'T') + (candidate.includes('+') || candidate.includes('Z') ? '' : '+08:00'));
        if (!Number.isNaN(parsed)) serverMs = parsed;
      }
    }

    if (serverMs !== null) {
      const midpoint = t0 + rttMs / 2;
      this.timeOffsetMs = Math.round(serverMs - midpoint);
    }
    this.lastRttMs = rttMs;
    this.lastSyncedAt = new Date().toISOString();
    return this.getServerTimeState();
  }

  async getProfile(): Promise<UserProfile> {
    const { json } = await this.requestJson<Record<string, unknown>>('/api/v1/profile');
    const data = (json.data ?? json) as Record<string, unknown>;
    const account = String(
      data.account ?? data.jaccount ?? data.username ?? data.user_name ?? data.code ?? '',
    ).trim();
    const studentId = String(data.code ?? data.student_id ?? data.studentId ?? data.no ?? '').trim();
    const emailRaw = String(data.email ?? '').trim();
    const email = emailRaw || deriveSjtuEmail(account);
    return {
      account: account || studentId,
      name: data.name ? String(data.name) : data.real_name ? String(data.real_name) : undefined,
      studentId: studentId || undefined,
      college: String(data.college ?? data.organize_name ?? data.department ?? data.academy ?? '') || undefined,
      email: email || undefined,
      phone: String(data.mobile ?? data.phone ?? data.tel ?? '') || undefined,
      raw: data,
    };
  }

  async getCategories(): Promise<ActivityCategory[]> {
    try {
      const { json } = await this.requestJson<Record<string, unknown>>(
        '/api/v1/system/activity_type?isAll=true',
      );
      const parsed = extractDektCategories(json.data);
      if (parsed.length > 0) {
        return parsed;
      }
    } catch {
      // Fall back to empty list rather than sending invalid hardcoded category IDs
    }

    return [];
  }

  async listActivities(params: ActivityListParams = {}): Promise<ActivityListResult> {
    const page = params.page ?? 1;
    const perPage = params.perPage ?? 9;
    const sp = buildActivityListSearchParams(params);

    const { json } = await this.requestJson<Record<string, unknown>>(
      `/api/v1/activity/list/home?${sp.toString()}`,
    );

    const payload = json.data;
    let rawItems: unknown[] = [];
    let total = 0;

    if (Array.isArray(payload)) {
      rawItems = payload;
      total = Number(json.total ?? (json.meta as Record<string, unknown> | undefined)?.total ?? payload.length);
    } else if (payload && typeof payload === 'object') {
      const p = payload as Record<string, unknown>;
      rawItems = Array.isArray(p.data) ? p.data : Array.isArray(p.list) ? p.list : Array.isArray(p.items) ? p.items : [];
      total = Number(p.total ?? json.total ?? rawItems.length);
    }

    const items: ActivitySummary[] = rawItems
      .map((entry): ActivitySummary | null => {
        if (!entry || typeof entry !== 'object') return null;
        const o = entry as Record<string, unknown>;
        const id = Number(o.id);
        if (!Number.isFinite(id)) return null;
        const method = o.method ? String(o.method) : undefined;
        const regTime = Array.isArray(o.registration_time) && o.registration_time.length >= 2
          ? ([String(o.registration_time[0] ?? ''), String(o.registration_time[1] ?? '')] as [string, string])
          : null;
        const actTime = Array.isArray(o.activity_time) && o.activity_time.length >= 2
          ? ([String(o.activity_time[0] ?? ''), String(o.activity_time[1] ?? '')] as [string, string])
          : null;
        return {
          id,
          name: String(o.name ?? '未命名活动'),
          img: o.img ? String(o.img) : undefined,
          sponsor: o.sponsor ? String(o.sponsor) : undefined,
          method,
          signedUpNum: Number(o.signed_up_num ?? 0),
          personNum: Number(o.person_num ?? 0),
          registrationTime: regTime,
          activityTime: actTime,
          address: o.address ? String(o.address) : undefined,
          presenter: o.presenter ? String(o.presenter) : undefined,
          categoryId: o.category_id ? Number(o.category_id) : undefined,
          public: o.public as number | boolean | undefined,
          isExternal: Boolean(method && method.includes('跳转')),
          raw: o,
        };
      })
      .filter((x): x is ActivitySummary => Boolean(x));

    return { items, total, page, perPage };
  }

  async getActivityDetail(id: number): Promise<ActivityDetail> {
    const { json } = await this.requestJson<Record<string, unknown>>(
      `/api/v1/activity/${id}?detail=1`,
    );
    const data = (json.data ?? json) as Record<string, unknown>;
    const base = (data.base_info ?? data) as Record<string, unknown>;
    const signUp = (data.sign_up_info ?? {}) as Record<string, unknown>;
    const { officialDetailUrl, officialSignUpUrl } = buildOfficialUrls(id);

    const regTimeArr = Array.isArray(signUp.registration_time)
      ? signUp.registration_time
      : Array.isArray(data.registration_time)
        ? data.registration_time
        : Array.isArray(base.registration_time)
          ? base.registration_time
          : null;

    const registrationStart = String(
      signUp.start_time ?? signUp.registration_start_time ?? regTimeArr?.[0] ?? '',
    ).trim() || undefined;
    const registrationEnd = String(
      signUp.end_time ?? signUp.registration_end_time ?? regTimeArr?.[1] ?? '',
    ).trim() || undefined;

    const rawFormDesign = signUp.form_design ?? data.form_design ?? null;

    return {
      id,
      name: String(base.name ?? data.name ?? `活动 #${id}`),
      sponsor: base.sponsor ? String(base.sponsor) : undefined,
      presenter: base.presenter ? String(base.presenter) : undefined,
      presenterBio: base.presenter_bio ? String(base.presenter_bio) : undefined,
      address: base.address ? String(base.address) : undefined,
      introduction: base.introduction ? String(base.introduction) : undefined,
      img: base.img ? String(base.img) : undefined,
      startTime: base.start_time ? String(base.start_time) : undefined,
      endTime: base.end_time ? String(base.end_time) : undefined,
      registrationStart,
      registrationEnd,
      method: signUp.method ? String(signUp.method) : base.method ? String(base.method) : undefined,
      personNum: Number(signUp.person_num ?? data.person_num ?? 0),
      signedUpNum: Number(data.signed_up_num ?? 0),
      inSignedUp: Boolean(data.in_signed_up),
      inCollection: Boolean(data.in_collection),
      inCalendar: Boolean(data.in_calendar),
      cancelSignUp: Boolean(signUp.cancel_sign_up),
      needSignIn: Boolean(signUp.need_sign_in),
      signUpUrl: signUp.sign_up_url ? String(signUp.sign_up_url) : undefined,
      needCaptcha: Boolean(signUp.need_captcha),
      formDesign: parseFormDesign(rawFormDesign),
      rawFormDesign,
      officialDetailUrl,
      officialSignUpUrl,
      raw: data,
    };
  }

  async submitSignUp(
    payload: {
      id: number;
      college: string;
      form_value: Record<string, unknown>;
    },
    timeoutMs?: number,
  ): Promise<SignUpSubmitResult> {
    try {
      const { status, json } = await this.requestJson<Record<string, unknown>>(
        '/api/v1/signUp',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
        timeoutMs,
      );

      const code = Number(json.code ?? status);
      const msg = String(json.msg ?? json.message ?? json.error ?? '').trim();
      const lower = msg.toLowerCase();

      const ok = (status >= 200 && status < 300) && (code === 200 || code === 0 || json.success === true);
      if (ok) {
        // Official signUp page (index.58428d46.js): when data === true, submission was queued asynchronously;
        // wait ~1.2s and verify the real outcome via GET /api/v1/signUp/result/{id}.
        if (json.data === true) {
          await new Promise((resolve) => setTimeout(resolve, 1200));
          try {
            const verify = await this.requestJson<Record<string, unknown>>(
              `/api/v1/signUp/result/${payload.id}`,
              { method: 'GET' },
              timeoutMs,
            );
            const vCode = Number(verify.json.code ?? verify.status);
            const vMsg = String(verify.json.msg ?? verify.json.message ?? '').trim();
            const vLower = vMsg.toLowerCase();
            if (verify.json.data === false || (vCode !== 200 && vCode !== 0)) {
              return {
                ok: false,
                code: vCode,
                message: vMsg || '异步报名未成功',
                needCaptcha: /(验证码|captcha|滑块|人机)/.test(vLower),
                quotaFull: /(已满|满员|名额|人数上限|无余票|full|quota)/.test(vLower),
                notStarted: /(未开始|尚未开始|不在报名时间|not start)/.test(vLower),
                ended: /(已结束|截止|过期|closed|ended)/.test(vLower),
                alreadySignedUp: /(已报名|重复报名|already)/.test(vLower),
                raw: verify.json,
              };
            }
            return { ok: true, code: vCode, message: vMsg || msg || '报名成功', raw: verify.json };
          } catch {
            // If result verification times out while server is overloaded, report optimistic queued message
            return { ok: true, code, message: msg || '报名请求已提交（队列确认超时，请稍后在「我的报名」核实）', raw: json };
          }
        }
        return { ok: true, code, message: msg || '报名成功', raw: json };
      }

      const isRateLimited =
        status === 429 ||
        code === 429 ||
        /(请求频率过快|过于频繁|频率限制|rate\s*limit|too many requests)/.test(lower);
      if (isRateLimited) {
        return {
          ok: false,
          code,
          message: msg || '请求频率过快，请稍后重试',
          rateLimited: true,
          retryAfterSec: parseRateLimitSeconds(msg) ?? 15,
          raw: json,
        };
      }

      const isServerOverload =
        status === 500 || status === 502 || status === 503 || status === 504;
      if (isServerOverload) {
        return {
          ok: false,
          code,
          message: msg || `服务器繁忙 (HTTP ${status})`,
          retryableNetworkError: true,
          raw: json,
        };
      }

      return {
        ok: false,
        code,
        message: msg || `报名失败 (HTTP ${status}, code ${code})`,
        needCaptcha: /(验证码|captcha|滑块|人机)/.test(lower),
        quotaFull: /(已满|满员|名额|人数上限|无余票|full|quota)/.test(lower),
        notStarted: /(未开始|尚未开始|不在报名时间|not start)/.test(lower),
        ended: /(已结束|截止|过期|closed|ended)/.test(lower),
        alreadySignedUp: /(已报名|重复报名|already)/.test(lower),
        raw: json,
      };
    } catch (err) {
      if (err instanceof ApiAuthError) {
        return { ok: false, authExpired: true, message: err.message };
      }
      const errObj = err as Error & { name?: string; httpStatus?: number; code?: string };
      const message = errObj instanceof Error ? errObj.message : String(err);
      const lower = message.toLowerCase();
      const isTimeout = errObj?.name === 'TimeoutError' || errObj?.name === 'AbortError' || lower.includes('timeout') || lower.includes('aborted');
      const isHttpOverload = errObj?.httpStatus === 429 || errObj?.httpStatus === 500 || errObj?.httpStatus === 502 || errObj?.httpStatus === 503 || errObj?.httpStatus === 504;
      const isNetworkErr =
        isTimeout ||
        isHttpOverload ||
        /(fetch failed|network|econnreset|econnrefused|etimedout|socket hang up)/.test(lower);

      if (errObj?.httpStatus === 429) {
        return {
          ok: false,
          rateLimited: true,
          retryAfterSec: parseRateLimitSeconds(message) ?? 15,
          message: '请求频率过快 (HTTP 429)',
        };
      }

      return {
        ok: false,
        retryableNetworkError: isNetworkErr,
        message: isTimeout ? `请求超时（>${Math.round((timeoutMs ?? this.requestTimeoutMs) / 1000)}s），已主动切断` : message,
      };
    }
  }

  async getColleges(): Promise<string[]> {
    try {
      const { json } = await this.requestJson<Record<string, unknown>>('/api/v1/dict/all');
      const data = (json.data ?? json) as Record<string, unknown>;
      const list = Array.isArray(data.college) ? data.college : [];
      const seen = new Set<string>();
      const out: string[] = [];
      for (const entry of list) {
        if (typeof entry === 'string') {
          const s = entry.trim();
          if (s && !seen.has(s)) {
            seen.add(s);
            out.push(s);
          }
          continue;
        }
        if (entry && typeof entry === 'object') {
          const o = entry as Record<string, unknown>;
          const s = String(o.name ?? o.label ?? o.title ?? o.value ?? '').trim();
          if (s && !seen.has(s)) {
            seen.add(s);
            out.push(s);
          }
        }
      }
      return out;
    } catch {
      return [];
    }
  }

  async getSignedUpList(params: { page?: number; perPage?: number; status?: string; query?: string } = {}) {
    const sp = new URLSearchParams();
    sp.set('page', String(params.page ?? 1));
    sp.set('per_page', String(params.perPage ?? 30));
    if (params.status && params.status !== 'all') {
      sp.set('status', params.status);
    }
    if (params.query && params.query.trim()) {
      sp.set('query', params.query.trim());
    }

    const { json } = await this.requestJson<Record<string, unknown>>(
      `/api/v1/signUp/activity/list?${sp.toString()}`,
    );
    const payload = json.data;
    let rawItems: unknown[] = [];
    let total = 0;

    if (Array.isArray(payload)) {
      rawItems = payload;
      total = Number(json.total ?? payload.length);
    } else if (payload && typeof payload === 'object') {
      const p = payload as Record<string, unknown>;
      rawItems = Array.isArray(p.data) ? p.data : Array.isArray(p.list) ? p.list : Array.isArray(p.items) ? p.items : [];
      total = Number(p.total ?? json.total ?? rawItems.length);
    }

    const items: SignedUpActivity[] = rawItems
      .map((entry): SignedUpActivity | null => {
        if (!entry || typeof entry !== 'object') return null;
        const o = entry as Record<string, unknown>;
        const activityId = Number(o.activity_id ?? o.id);
        if (!Number.isFinite(activityId)) return null;
        const { officialDetailUrl } = buildOfficialUrls(activityId);
        return {
          id: activityId,
          signUpId: o.sign_up_id ? Number(o.sign_up_id) : o.id ? Number(o.id) : undefined,
          name: String(o.name ?? o.activity_name ?? `活动 #${activityId}`),
          sponsor: o.sponsor ? String(o.sponsor) : undefined,
          address: o.address ? String(o.address) : undefined,
          startTime: o.start_time ? String(o.start_time) : undefined,
          endTime: o.end_time ? String(o.end_time) : undefined,
          status: String(o.status_code ?? o.sign_up_status ?? o.status ?? 'applied'),
          cancelAllowed: o.cancel_sign_up !== undefined ? Boolean(o.cancel_sign_up) : true,
          officialDetailUrl,
          raw: o,
        };
      })
      .filter((x): x is SignedUpActivity => Boolean(x));

    return { items, total };
  }

  async cancelSignUp(id: number): Promise<void> {
    const { json, status } = await this.requestJson<Record<string, unknown>>(
      `/api/v1/signUp/${id}`,
      { method: 'DELETE' },
    );
    const code = Number(json.code ?? status);
    if (status >= 400 || (code !== 200 && code !== 0 && json.success === false)) {
      throw new Error(String(json.msg ?? json.message ?? `取消报名失败 (${code})`));
    }
  }

  async getCoverImageDataUrl(imgId: string): Promise<string | null> {
    if (!imgId) return null;
    if (this.coverCache.has(imgId)) return this.coverCache.get(imgId)!;

    try {
      const url = imgId.startsWith('http') ? imgId : `${ACTIVITY_BASE_URL}/api/v1/public/file/${imgId}`;
      const res = await fetch(url, { headers: this.headers() });
      if (!res.ok) return null;
      const contentType = res.headers.get('content-type') || 'image/jpeg';
      const buf = Buffer.from(await res.arrayBuffer());
      const dataUrl = `data:${contentType};base64,${buf.toString('base64')}`;
      if (this.coverCache.size > 120) {
        const firstKey = this.coverCache.keys().next().value;
        if (firstKey) this.coverCache.delete(firstKey);
      }
      this.coverCache.set(imgId, dataUrl);
      return dataUrl;
    } catch {
      return null;
    }
  }
}
