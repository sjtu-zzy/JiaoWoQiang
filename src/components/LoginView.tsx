import { useEffect, useRef, useState, useCallback, type FormEvent } from 'react';
import {
  Zap,
  QrCode,
  KeyRound,
  Globe,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  ShieldCheck,
} from 'lucide-react';
import type { AuthState, QrLoginStatus } from '../shared/types.ts';

type LoginTab = 'password' | 'qr' | 'window';

export function LoginView({ onSuccess }: { onSuccess: (state: AuthState) => void }) {
  const [activeTab, setActiveTab] = useState<LoginTab>('qr');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [captcha, setCaptcha] = useState('');

  const [captchaImg, setCaptchaImg] = useState('');
  const [qrImg, setQrImg] = useState('');
  const [qrStatus, setQrStatus] = useState<QrLoginStatus>({ state: 'waiting', message: '正在获取登录二维码...' });

  const [loadingInit, setLoadingInit] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;
  const didInitRef = useRef(false);

  const initSession = useCallback(async () => {
    setLoadingInit(true);
    setError('');
    setQrStatus({ state: 'waiting', message: '正在连接 jAccount...' });
    try {
      const res = await window.jwq.auth.initLoginSession();
      if (!res.ok || !res.data) {
        setError(res.error || '初始化 jAccount 登录失败');
        setQrStatus({ state: 'error', message: res.error || '获取二维码失败' });
        return;
      }
      setCaptchaImg(res.data.captchaImageDataUrl);
      setQrImg(res.data.qrImageDataUrl);
      if (res.data.hasQr) {
        setQrStatus({ state: 'waiting', message: '请使用交我办或微信扫码登录' });
      } else {
        setQrStatus({ state: 'error', message: '未能获取登录二维码，请点击刷新或改用账号密码/内置窗口登录' });
      }
    } finally {
      setLoadingInit(false);
    }
  }, []);

  useEffect(() => {
    if (!didInitRef.current) {
      didInitRef.current = true;
      void initSession();
    }
    const unsub = window.jwq.auth.onQrStatus((status) => {
      if (status.state === 'waiting' && status.qrImageDataUrl) {
        setQrImg(status.qrImageDataUrl);
      }
      setQrStatus(status);
      if (status.state === 'success') {
        onSuccessRef.current(status.auth);
      }
    });
    return unsub;
  }, [initSession]);

  const handleRefreshCaptcha = async () => {
    setError('');
    const res = await window.jwq.auth.refreshCaptcha();
    if (res.ok && res.data) {
      setCaptchaImg(res.data);
      setCaptcha('');
    } else {
      setError(res.error || '刷新验证码失败');
    }
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password || !captcha.trim()) {
      setError('请完整填写 jAccount 账号、密码和验证码');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const res = await window.jwq.auth.loginWithPassword(username, password, captcha);
      if (res.ok && res.data) {
        onSuccess(res.data);
      } else {
        setError(res.error || '登录失败');
        await handleRefreshCaptcha();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleWindowLogin = async () => {
    setSubmitting(true);
    setError('');
    try {
      const res = await window.jwq.auth.openWindowLogin();
      if (res.ok && res.data) {
        onSuccess(res.data);
      } else {
        setError(res.error || '内置窗口登录未完成');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-100 via-rose-50/40 to-slate-100 p-6">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl shadow-slate-200/80 border border-slate-200 overflow-hidden">
        {/* Header */}
        <div className="bg-gradient-to-r from-rose-700 to-rose-600 px-7 py-6 text-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/20 backdrop-blur flex items-center justify-center">
              <Zap className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-wide">交我抢</h1>
              <p className="text-xs text-rose-100">上海交通大学第二课堂自动报名助手</p>
            </div>
          </div>
        </div>

        {/* Method Tabs */}
        <div className="px-6 pt-5">
          <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-xl text-xs font-medium">
            <button
              type="button"
              onClick={() => {
                setActiveTab('qr');
                setError('');
              }}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-lg transition-all cursor-pointer ${
                activeTab === 'qr'
                  ? 'bg-white text-rose-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <QrCode className="w-3.5 h-3.5" />
              扫码登录
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('password');
                setError('');
              }}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-lg transition-all cursor-pointer ${
                activeTab === 'password'
                  ? 'bg-white text-rose-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              账密登录
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('window');
                setError('');
              }}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-lg transition-all cursor-pointer ${
                activeTab === 'window'
                  ? 'bg-white text-rose-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              窗口登录
            </button>
          </div>
        </div>

        <div className="p-6">
          {error && (
            <div className="mb-4 flex items-start gap-2 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {activeTab === 'qr' && (
            <div className="flex flex-col items-center text-center">
              <div className="w-48 h-48 rounded-2xl border border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden mb-3 relative">
                {loadingInit ? (
                  <RefreshCw className="w-6 h-6 text-rose-600 animate-spin" />
                ) : qrImg ? (
                  <img src={qrImg} alt="jAccount 扫码登录" className="w-full h-full object-contain p-2" />
                ) : (
                  <QrCode className="w-12 h-12 text-slate-300" />
                )}
              </div>

              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700 mb-3">
                {qrStatus.state === 'scanned' || qrStatus.state === 'confirmed' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                ) : qrStatus.state === 'error' || qrStatus.state === 'expired' ? (
                  <AlertCircle className="w-4 h-4 text-amber-600" />
                ) : null}
                <span>{qrStatus.state === 'success' ? '登录成功，正在进入...' : qrStatus.message}</span>
              </div>

              <button
                type="button"
                onClick={async () => {
                  const res = await window.jwq.auth.refreshQrCode();
                  if (!res.ok || !res.data) {
                    void initSession();
                  } else {
                    setQrStatus({ state: 'waiting', message: '正在刷新二维码...' });
                  }
                }}
                disabled={loadingInit}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingInit ? 'animate-spin' : ''}`} />
                刷新二维码
              </button>
              <p className="mt-4 text-[11px] text-slate-400">
                推荐方式：无需输入密码或验证码，登录态仅保存在本地
              </p>
            </div>
          )}

          {activeTab === 'password' && (
            <form onSubmit={handlePasswordSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  jAccount 用户名
                </label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="请输入您的 jAccount 账号"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  jAccount 密码
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="请输入您的密码"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  图形验证码（点击图片可刷新）
                </label>
                <div className="flex items-center gap-2.5">
                  <input
                    type="text"
                    value={captcha}
                    onChange={(e) => setCaptcha(e.target.value)}
                    placeholder="输入 4 位验证码"
                    className="flex-1 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-100"
                  />
                  <button
                    type="button"
                    onClick={() => void handleRefreshCaptcha()}
                    title="点击刷新验证码"
                    className="h-10 w-28 shrink-0 rounded-xl border border-slate-200 bg-slate-50 overflow-hidden flex items-center justify-center hover:border-rose-300 cursor-pointer"
                  >
                    {captchaImg ? (
                      <img src={captchaImg} alt="验证码" className="w-full h-full object-cover" />
                    ) : (
                      <RefreshCw className="w-4 h-4 text-slate-400" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting || loadingInit}
                className="w-full rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-medium text-sm py-2.5 transition-colors disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
              >
                {submitting && <RefreshCw className="w-4 h-4 animate-spin" />}
                登录第二课堂
              </button>
            </form>
          )}

          {activeTab === 'window' && (
            <div className="space-y-4 text-center py-2">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-slate-100 flex items-center justify-center text-rose-600">
                <Globe className="w-7 h-7" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-slate-800">内置官方登录窗口（兜底推荐）</h3>
                <p className="text-xs text-slate-500 leading-relaxed">
                  如遇短信验证、扫码通道异常或 jAccount 登录页改版，可直接打开官方登录窗口，登录成功后软件会自动读取登录态并关闭窗口。
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleWindowLogin()}
                disabled={submitting}
                className="w-full rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-medium text-sm py-2.5 transition-colors disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
              >
                {submitting && <RefreshCw className="w-4 h-4 animate-spin" />}
                打开 jAccount 官方登录窗口
              </button>
            </div>
          )}

          <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
            账号与登录凭据仅在本地加密保存，不经过任何第三方服务器
          </div>
        </div>
      </div>
    </div>
  );
}
