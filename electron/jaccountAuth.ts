import { BrowserWindow, session } from 'electron';
import type { LoginSessionInfo, QrLoginStatus } from '../src/shared/types.ts';
import { ACTIVITY_BASE_URL } from './activityApi.ts';

const JACCOUNT_ORIGIN = 'https://jaccount.sjtu.edu.cn';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

interface LoginFormContext {
  sid: string;
  returl: string;
  se: string;
  v: string;
  client: string;
  uuid: string;
  ts: string;
  sig: string;
  loginUrl: string;
}

class SimpleCookieJar {
  private map = new Map<string, string>();

  updateFromHeaders(headers: Headers): void {
    const getSetCookie = (headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
    const rawList = typeof getSetCookie === 'function' ? getSetCookie.call(headers) : [];
    const fallback = headers.get('set-cookie');
    const cookies = rawList.length > 0 ? rawList : fallback ? [fallback] : [];

    for (const raw of cookies) {
      const firstPart = raw.split(';')[0]?.trim();
      if (!firstPart) continue;
      const eq = firstPart.indexOf('=');
      if (eq <= 0) continue;
      const key = firstPart.slice(0, eq).trim();
      const val = firstPart.slice(eq + 1).trim();
      if (val) this.map.set(key, val);
    }
  }

  getHeader(): string {
    return Array.from(this.map.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  get(key: string): string | undefined {
    return this.map.get(key);
  }
}

function matchField(html: string, pattern: RegExp): string {
  const m = html.match(pattern);
  return m?.[1]?.trim() ?? '';
}

function extractHiddenFields(html: string, loginUrl: string): LoginFormContext {
  const urlObj = new URL(loginUrl);
  const inputVal = (name: string) =>
    matchField(html, new RegExp(`name=["']${name}["'][^>]*value=["']([^"']*)["']`, 'i')) ||
    matchField(html, new RegExp(`value=["']([^"']*)["'][^>]*name=["']${name}["']`, 'i')) ||
    matchField(html, new RegExp(`["']?${name}["']?\\s*[:=]\\s*["']([^"']+)["']`, 'i'));

  const sid = inputVal('sid') || urlObj.searchParams.get('sid') || 'jaoauth220160718';
  const returl = inputVal('returl') || urlObj.searchParams.get('returl') || '';
  const se = inputVal('se') || urlObj.searchParams.get('se') || '';
  const v = inputVal('v') || '';
  const client = inputVal('client') || urlObj.searchParams.get('client') || '';
  const uuid =
    inputVal('uuid') ||
    matchField(html, /captcha\?uuid=([a-zA-Z0-9-]+)/i) ||
    matchField(html, /qrcode\?uuid=([a-zA-Z0-9-]+)/i);
  const ts =
    matchField(html, /qrcode\?[^"']*ts=([0-9]+)/i) ||
    inputVal('ts');
  const sig =
    matchField(html, /qrcode\?[^"']*sig=([a-zA-Z0-9_%-]+)/i) ||
    inputVal('sig');

  return { sid, returl, se, v, client, uuid, ts, sig, loginUrl };
}

function extractTokenFromTextOrCookies(text: string, jar: SimpleCookieJar): string {
  const cookieToken = jar.get('IMPSA-Token');
  if (cookieToken) return cookieToken;

  try {
    const json = JSON.parse(text) as Record<string, unknown>;
    const data = json.data;
    if (typeof data === 'string' && data.length > 10) return data;
    if (data && typeof data === 'object') {
      const o = data as Record<string, unknown>;
      const t = o.token ?? o.access_token ?? o.accessToken ?? o['IMPSA-Token'];
      if (typeof t === 'string' && t.length > 10) return t;
    }
    const direct = json.token ?? json.access_token ?? json['IMPSA-Token'];
    if (typeof direct === 'string' && direct.length > 10) return direct;
  } catch {
    // not json
  }
  return '';
}

export class JAccountAuthService {
  private jar = new SimpleCookieJar();
  private ctx: LoginFormContext | null = null;
  private qrWs: WebSocket | null = null;
  private loginWin: BrowserWindow | null = null;
  private onQrStatus: (status: QrLoginStatus) => void;
  private onTokenObtained: (token: string) => Promise<void>;

  constructor(
    onQrStatus: (status: QrLoginStatus) => void,
    onTokenObtained: (token: string) => Promise<void>,
  ) {
    this.onQrStatus = onQrStatus;
    this.onTokenObtained = onTokenObtained;
  }

  cleanup(): void {
    if (this.qrWs) {
      try {
        this.qrWs.close();
      } catch {
        // ignore
      }
      this.qrWs = null;
    }
  }

  private async fetchWithJar(url: string, init: RequestInit = {}): Promise<Response> {
    const cookie = this.jar.getHeader();
    const res = await fetch(url, {
      ...init,
      headers: {
        'User-Agent': UA,
        Accept: init.headers ? undefined : '*/*',
        ...(cookie ? { Cookie: cookie } : {}),
        ...(init.headers as Record<string, string> | undefined),
      } as Record<string, string>,
    });
    this.jar.updateFromHeaders(res.headers);
    return res;
  }

  private async followRedirectsForCode(startUrl: string, maxHops = 10): Promise<string> {
    let url = startUrl;
    for (let i = 0; i < maxHops; i++) {
      const parsed = new URL(url);
      const code = parsed.searchParams.get('code');
      if (code && url.includes('activity.sjtu.edu.cn')) {
        return code;
      }

      const res = await this.fetchWithJar(url, {
        redirect: 'manual',
        headers: {
          Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
          Referer: `${JACCOUNT_ORIGIN}/`,
        },
      });

      const loc = res.headers.get('location');
      if (loc) {
        url = new URL(loc, url).toString();
        const locUrl = new URL(url);
        const locCode = locUrl.searchParams.get('code');
        if (locCode) return locCode;
        continue;
      }

      const body = await res.text();
      if (body.includes('invalid') || body.includes('错误') || body.includes('验证码') || body.includes('wrong')) {
        const errMatch = body.match(/class=["'][^"']*warn[^"']*["'][^>]*>([^<]+)</i);
        throw new Error(errMatch?.[1]?.trim() || '账号、密码或验证码错误');
      }
      const codeInBody = body.match(/[?&]code=([a-zA-Z0-9_-]+)/);
      if (codeInBody?.[1]) return codeInBody[1];

      throw new Error('登录未跳转到授权回调地址，请检查账号密码与验证码，或尝试扫码/内置窗口登录');
    }
    throw new Error('jAccount 重定向次数过多');
  }

  private async exchangeCodeForToken(code: string): Promise<string> {
    const res = await this.fetchWithJar(
      `${ACTIVITY_BASE_URL}/api/v1/login/token?code=${encodeURIComponent(code)}`,
      {
        headers: {
          Accept: 'application/json, text/plain, */*',
          Referer: `${ACTIVITY_BASE_URL}/dekt?locale=zh`,
        },
      },
    );
    const text = await res.text();
    const token = extractTokenFromTextOrCookies(text, this.jar);
    if (!token) {
      throw new Error('已通过 jAccount 验证，但未能提取第二课堂 IMPSA-Token，请改用内置窗口登录重试');
    }
    return token;
  }

  async initLoginSession(): Promise<LoginSessionInfo> {
    this.cleanup();
    this.jar = new SimpleCookieJar();

    const loginUrlRes = await this.fetchWithJar(`${ACTIVITY_BASE_URL}/api/v1/login/url`, {
      headers: {
        Accept: 'application/json, text/plain, */*',
        Referer: `${ACTIVITY_BASE_URL}/dekt?locale=zh`,
      },
    });
    const loginUrlJson = (await loginUrlRes.json()) as Record<string, unknown>;
    const loginUrl =
      typeof loginUrlJson.data === 'string'
        ? loginUrlJson.data
        : String(
            (loginUrlJson.data as Record<string, unknown> | undefined)?.url ??
              loginUrlJson.url ??
              '',
          );

    if (!loginUrl || !loginUrl.startsWith('http')) {
      throw new Error('无法获取 jAccount 登录授权地址');
    }

    const pageRes = await this.fetchWithJar(loginUrl, {
      redirect: 'follow',
      headers: {
        Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
        Referer: `${ACTIVITY_BASE_URL}/`,
      },
    });
    const html = await pageRes.text();
    this.ctx = extractHiddenFields(html, pageRes.url || loginUrl);

    if (!this.ctx.uuid) {
      throw new Error('未能解析 jAccount 登录页面参数（uuid），请使用「内置浏览器登录」');
    }

    const captchaImageDataUrl = await this.fetchImageDataUrl(
      `${JACCOUNT_ORIGIN}/jaccount/captcha?uuid=${encodeURIComponent(this.ctx.uuid)}&t=${Date.now()}`,
      pageRes.url || loginUrl,
    );

    let qrImageDataUrl = '';
    const refererUrl = pageRes.url || loginUrl;
    if (this.ctx.ts && this.ctx.sig) {
      try {
        qrImageDataUrl = await this.fetchImageDataUrl(
          `${JACCOUNT_ORIGIN}/jaccount/qrcode?uuid=${encodeURIComponent(this.ctx.uuid)}&ts=${encodeURIComponent(this.ctx.ts)}&sig=${encodeURIComponent(this.ctx.sig)}`,
          refererUrl,
        );
      } catch {
        qrImageDataUrl = '';
      }
      this.startQrWebSocket(this.ctx.uuid, refererUrl);
    } else {
      // jAccount dynamically issues QR ts/sig over WebSocket in response to UPDATE_QR_CODE
      qrImageDataUrl = await this.startQrWebSocketAndWaitForQr(this.ctx.uuid, refererUrl, 6000);
    }

    if (qrImageDataUrl) {
      this.onQrStatus({ state: 'waiting', message: '请使用交我办或微信扫码登录', qrImageDataUrl });
    }

    return {
      uuid: this.ctx.uuid,
      captchaImageDataUrl,
      qrImageDataUrl,
      hasQr: Boolean(qrImageDataUrl),
    };
  }

  refreshQrCode(): boolean {
    if (this.qrWs && this.qrWs.readyState === WebSocket.OPEN) {
      try {
        this.qrWs.send(JSON.stringify({ type: 'UPDATE_QR_CODE' }));
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  private async fetchImageDataUrl(url: string, referer: string): Promise<string> {
    const res = await this.fetchWithJar(url, {
      headers: {
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        Referer: referer,
      },
    });
    if (!res.ok) {
      throw new Error(`图片加载失败 (HTTP ${res.status})`);
    }
    const contentType = res.headers.get('content-type') || 'image/jpeg';
    const buf = Buffer.from(await res.arrayBuffer());
    return `data:${contentType};base64,${buf.toString('base64')}`;
  }

  async refreshCaptcha(): Promise<string> {
    if (!this.ctx?.uuid) {
      const info = await this.initLoginSession();
      return info.captchaImageDataUrl;
    }
    return this.fetchImageDataUrl(
      `${JACCOUNT_ORIGIN}/jaccount/captcha?uuid=${encodeURIComponent(this.ctx.uuid)}&t=${Date.now()}`,
      this.ctx.loginUrl,
    );
  }

  async loginWithPassword(username: string, password: string, captcha: string): Promise<string> {
    if (!this.ctx) {
      throw new Error('登录会话尚未初始化，请刷新验证码');
    }
    if (!username.trim() || !password || !captcha.trim()) {
      throw new Error('请完整填写 jAccount 账号、密码和验证码');
    }

    const body = new URLSearchParams({
      sid: this.ctx.sid,
      returl: this.ctx.returl,
      se: this.ctx.se,
      v: this.ctx.v,
      client: this.ctx.client,
      uuid: this.ctx.uuid,
      user: username.trim(),
      pass: password,
      captcha: captcha.trim(),
      lt: 'p',
      gologin: '',
    });

    const res = await this.fetchWithJar(`${JACCOUNT_ORIGIN}/jaccount/ulogin`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
        Origin: JACCOUNT_ORIGIN,
        Referer: this.ctx.loginUrl,
      },
      body: body.toString(),
    });

    const loc = res.headers.get('location');
    if (!loc) {
      const html = await res.text();
      if (html.includes('验证码')) {
        throw new Error('验证码错误，请刷新验证码后重试');
      }
      if (html.includes('用户名或密码') || html.includes('password') || html.includes('invalid')) {
        throw new Error('jAccount 用户名或密码错误');
      }
      throw new Error('登录失败，请检查账号密码验证码或改用扫码/内置窗口登录');
    }

    const nextUrl = new URL(loc, `${JACCOUNT_ORIGIN}/jaccount/ulogin`).toString();
    const code = await this.followRedirectsForCode(nextUrl);
    const token = await this.exchangeCodeForToken(code);
    this.cleanup();
    return token;
  }

  private startQrWebSocketAndWaitForQr(
    uuid: string,
    referer: string,
    timeoutMs: number,
  ): Promise<string> {
    return new Promise<string>((resolve) => {
      let settled = false;
      const done = (img: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(img);
      };
      const timer = setTimeout(() => done(''), timeoutMs);
      this.startQrWebSocket(uuid, referer, done);
    });
  }

  private async fetchQrFromPayload(
    uuid: string,
    payload: Record<string, unknown>,
    referer: string,
  ): Promise<string> {
    const inner = (
      payload.payload && typeof payload.payload === 'object'
        ? payload.payload
        : payload
    ) as Record<string, unknown>;
    const ts = inner.ts !== undefined && inner.ts !== null ? String(inner.ts).trim() : '';
    const sig = inner.sig !== undefined && inner.sig !== null ? String(inner.sig).trim() : '';
    if (!ts || !sig) return '';

    if (this.ctx && this.ctx.uuid === uuid) {
      this.ctx.ts = ts;
      this.ctx.sig = sig;
    }

    return this.fetchImageDataUrl(
      `${JACCOUNT_ORIGIN}/jaccount/qrcode?uuid=${encodeURIComponent(uuid)}&ts=${encodeURIComponent(ts)}&sig=${encodeURIComponent(sig)}`,
      referer,
    );
  }

  private startQrWebSocket(
    uuid: string,
    referer: string,
    onFirstQr?: (dataUrl: string) => void,
  ): void {
    this.cleanup();
    let firstHandled = false;
    try {
      const ws = new WebSocket(`wss://jaccount.sjtu.edu.cn/jaccount/sub/${encodeURIComponent(uuid)}`);
      this.qrWs = ws;

      ws.addEventListener('open', () => {
        try {
          ws.send(JSON.stringify({ type: 'UPDATE_QR_CODE' }));
        } catch {
          if (!firstHandled) {
            firstHandled = true;
            onFirstQr?.('');
          }
        }
      });

      ws.addEventListener('message', (event) => {
        const raw = typeof event.data === 'string' ? event.data : '';
        if (!raw) return;
        let payload: Record<string, unknown> = {};
        try {
          payload = JSON.parse(raw) as Record<string, unknown>;
        } catch {
          return;
        }
        const type = String(payload.type ?? '').toUpperCase();
        if (type === 'UPDATE_QR_CODE') {
          void this.fetchQrFromPayload(uuid, payload, referer)
            .then((qrImageDataUrl) => {
              if (!firstHandled) {
                firstHandled = true;
                onFirstQr?.(qrImageDataUrl);
              } else if (qrImageDataUrl) {
                this.onQrStatus({
                  state: 'waiting',
                  message: '请使用交我办或微信扫码登录',
                  qrImageDataUrl,
                });
              }
            })
            .catch(() => {
              if (!firstHandled) {
                firstHandled = true;
                onFirstQr?.('');
              }
              this.onQrStatus({ state: 'error', message: '二维码图片加载失败，请点击刷新' });
            });
        } else if (type === 'SCAN' || type === 'SCANNED') {
          this.onQrStatus({ state: 'scanned', message: '已扫码，请在手机端确认登录' });
        } else if (type === 'LOGIN' || type === 'CONFIRM') {
          this.onQrStatus({ state: 'confirmed', message: '已确认，正在获取登录态...' });
          void this.completeQrLogin(uuid);
        } else if (type === 'TIMEOUT' || type === 'EXPIRED') {
          this.onQrStatus({ state: 'expired', message: '二维码已过期，请点击刷新' });
          this.cleanup();
        }
      });

      ws.addEventListener('error', () => {
        if (!firstHandled) {
          firstHandled = true;
          onFirstQr?.('');
        }
        if (this.qrWs === ws) {
          this.onQrStatus({ state: 'error', message: '扫码通道连接失败，请刷新二维码或改用内置窗口登录' });
        }
      });

      ws.addEventListener('close', () => {
        if (!firstHandled) {
          firstHandled = true;
          onFirstQr?.('');
        }
      });
    } catch {
      if (!firstHandled) {
        firstHandled = true;
        onFirstQr?.('');
      }
      this.onQrStatus({ state: 'error', message: '无法创建扫码监听通道，请改用账密或内置窗口登录' });
    }
  }

  private async completeQrLogin(uuid: string): Promise<void> {
    try {
      const code = await this.followRedirectsForCode(
        `${JACCOUNT_ORIGIN}/jaccount/expresslogin?uuid=${encodeURIComponent(uuid)}`,
      );
      const token = await this.exchangeCodeForToken(code);
      this.cleanup();
      await this.onTokenObtained(token);
    } catch (err) {
      this.onQrStatus({
        state: 'error',
        message: err instanceof Error ? err.message : '扫码登录完成失败，请重试',
      });
    }
  }

  async openWindowLogin(): Promise<string> {
    if (this.loginWin && !this.loginWin.isDestroyed()) {
      this.loginWin.focus();
      throw new Error('登录窗口已经打开，请在弹出窗口中完成登录');
    }

    const partition = 'persist:sjtu-auth';
    const authSession = session.fromPartition(partition);
    await authSession.clearStorageData({ storages: ['cookies'] });

    return new Promise<string>((resolve, reject) => {
      let settled = false;
      const win = new BrowserWindow({
        width: 1024,
        height: 760,
        title: 'jAccount 统一身份认证 - 交我抢',
        autoHideMenuBar: true,
        webPreferences: {
          partition,
          contextIsolation: true,
          nodeIntegration: false,
        },
      });
      this.loginWin = win;

      const checkForToken = async () => {
        if (settled || win.isDestroyed()) return;
        try {
          const cookies = await authSession.cookies.get({
            url: ACTIVITY_BASE_URL,
            name: 'IMPSA-Token',
          });
          const token = cookies[0]?.value?.trim();
          if (token) {
            settled = true;
            win.close();
            this.loginWin = null;
            resolve(token);
          }
        } catch {
          // ignore transient checks
        }
      };

      const pollTimer = setInterval(() => {
        void checkForToken();
      }, 600);

      win.webContents.on('did-navigate', () => {
        void checkForToken();
      });
      win.webContents.on('did-finish-load', () => {
        void checkForToken();
      });

      win.on('closed', () => {
        clearInterval(pollTimer);
        this.loginWin = null;
        if (!settled) {
          settled = true;
          reject(new Error('已取消内置窗口登录'));
        }
      });

      void win.loadURL(`${ACTIVITY_BASE_URL}/dekt?locale=zh`);
    });
  }
}
