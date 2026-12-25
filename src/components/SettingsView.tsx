import { useEffect, useState } from 'react';
import {
  Save,
  RotateCcw,
  Bell,
  Mail,
  Zap,
  Radar,
  UserCheck,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import type { AppSettings } from '../shared/types.ts';
import {
  DEFAULT_TIMING_SETTINGS,
  TIMING_CONSTRAINTS,
  deriveSjtuEmail,
} from '../shared/defaults.ts';

export function SettingsView({ userAccount }: { userAccount: string }) {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [colleges, setColleges] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [testingEmail, setTestingEmail] = useState(false);

  const defaultEmail = deriveSjtuEmail(userAccount);

  useEffect(() => {
    void Promise.all([
      window.jwq.settings.get(),
      window.jwq.activity.colleges(),
    ]).then(([s, collegeRes]) => {
      if (defaultEmail && !s.notification.recipientEmail) {
        s.notification.recipientEmail = defaultEmail;
      }
      if (defaultEmail && !s.notification.smtpUser) {
        s.notification.smtpUser = defaultEmail;
      }
      if (defaultEmail && !s.profileTemplate.email) {
        s.profileTemplate.email = defaultEmail;
      }
      setSettings(s);
      if (collegeRes.ok && collegeRes.data) {
        setColleges(collegeRes.data);
      }
    });
  }, [defaultEmail]);

  if (!settings) {
    return <div className="text-sm text-slate-400 p-4">正在加载配置...</div>;
  }

  const handleSave = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const res = await window.jwq.settings.save(settings);
      if (res.ok && res.data) {
        setSettings(res.data);
        setMessage({ type: 'ok', text: '设置已保存，所有等待中/监控中任务已应用最新间隔。' });
      } else {
        setMessage({ type: 'err', text: res.error || '保存失败' });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleResetTiming = async () => {
    setSettings((prev) =>
      prev ? { ...prev, timing: { ...DEFAULT_TIMING_SETTINGS } } : prev,
    );
    setMessage({ type: 'ok', text: '已恢复默认频率参数，请点击「保存所有设置」生效。' });
  };

  const handleTestDesktop = async () => {
    const res = await window.jwq.notify.testDesktop();
    if (res.ok) {
      setMessage({ type: 'ok', text: '已发送测试桌面通知，请查看系统右下角。' });
    } else {
      setMessage({ type: 'err', text: res.error || '桌面通知发送失败' });
    }
  };

  const handleTestEmail = async () => {
    setTestingEmail(true);
    setMessage(null);
    try {
      const res = await window.jwq.notify.testEmail(settings.notification);
      if (res.ok) {
        setMessage({ type: 'ok', text: `测试邮件已发送至 ${settings.notification.recipientEmail}` });
      } else {
        setMessage({ type: 'err', text: res.error || '邮件发送失败' });
      }
    } finally {
      setTestingEmail(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6 pb-8">
      {message && (
        <div
          className={`flex items-center gap-2 rounded-xl px-4 py-3 text-xs border ${
            message.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {message.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{message.text}</span>
        </div>
      )}

      {/* Timing Settings — Separated for Scheduled Rush vs Vacancy Monitor */}
      <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">重复提交与监控间隔设置</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              定时开抢与满员捡漏使用独立的频率参数，避免高频请求触发校园网风控
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleResetTiming()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 text-xs text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            恢复默认
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Scheduled Rush */}
          <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-4 space-y-3">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-rose-800">
              <Zap className="w-4 h-4" />
              定时开抢设置（较短间隔）
            </div>

            <div>
              <label className="block text-xs text-slate-700 mb-1">
                重复提交间隔（毫秒，{TIMING_CONSTRAINTS.scheduledRetryIntervalMs.min}~{TIMING_CONSTRAINTS.scheduledRetryIntervalMs.max}ms）
              </label>
              <input
                type="number"
                min={TIMING_CONSTRAINTS.scheduledRetryIntervalMs.min}
                max={TIMING_CONSTRAINTS.scheduledRetryIntervalMs.max}
                step={TIMING_CONSTRAINTS.scheduledRetryIntervalMs.step}
                value={settings.timing.scheduledRetryIntervalMs}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    timing: {
                      ...settings.timing,
                      scheduledRetryIntervalMs: Number(e.target.value),
                    },
                  })
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-rose-500"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                默认 {DEFAULT_TIMING_SETTINGS.scheduledRetryIntervalMs}ms，仅在开抢时刻生效
              </p>
            </div>

            <div>
              <label className="block text-xs text-slate-700 mb-1">
                最大连续重试次数（{TIMING_CONSTRAINTS.scheduledMaxRetries.min}~{TIMING_CONSTRAINTS.scheduledMaxRetries.max}次）
              </label>
              <input
                type="number"
                min={TIMING_CONSTRAINTS.scheduledMaxRetries.min}
                max={TIMING_CONSTRAINTS.scheduledMaxRetries.max}
                value={settings.timing.scheduledMaxRetries}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    timing: {
                      ...settings.timing,
                      scheduledMaxRetries: Number(e.target.value),
                    },
                  })
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-rose-500"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-700 mb-1">
                持续抗卡死最长时间（分钟，{TIMING_CONSTRAINTS.scheduledMaxDurationMin.min}~{TIMING_CONSTRAINTS.scheduledMaxDurationMin.max}分钟）
              </label>
              <input
                type="number"
                min={TIMING_CONSTRAINTS.scheduledMaxDurationMin.min}
                max={TIMING_CONSTRAINTS.scheduledMaxDurationMin.max}
                value={settings.timing.scheduledMaxDurationMin}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    timing: {
                      ...settings.timing,
                      scheduledMaxDurationMin: Number(e.target.value),
                    },
                  })
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-rose-500"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                遇到 502/503/504、超时或服务端限流时持续坚持重试，不消耗常规重试次数
              </p>
            </div>

            <div>
              <label className="block text-xs text-slate-700 mb-1">
                单次请求超时切断（毫秒，{TIMING_CONSTRAINTS.requestTimeoutMs.min}~{TIMING_CONSTRAINTS.requestTimeoutMs.max}ms）
              </label>
              <input
                type="number"
                min={TIMING_CONSTRAINTS.requestTimeoutMs.min}
                max={TIMING_CONSTRAINTS.requestTimeoutMs.max}
                step={TIMING_CONSTRAINTS.requestTimeoutMs.step}
                value={settings.timing.requestTimeoutMs}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    timing: {
                      ...settings.timing,
                      requestTimeoutMs: Number(e.target.value),
                    },
                  })
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-rose-500"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                若服务端返回「请求频率过快，请 N 秒后重试」，会自动等待 N + 0.5 秒后继续
              </p>
            </div>

            <div>
              <label className="block text-xs text-slate-700 mb-1">
                开抢延后偏移（毫秒，{TIMING_CONSTRAINTS.scheduledLaunchOffsetMs.min}~{TIMING_CONSTRAINTS.scheduledLaunchOffsetMs.max}ms）
              </label>
              <input
                type="number"
                min={TIMING_CONSTRAINTS.scheduledLaunchOffsetMs.min}
                max={TIMING_CONSTRAINTS.scheduledLaunchOffsetMs.max}
                step={TIMING_CONSTRAINTS.scheduledLaunchOffsetMs.step}
                value={settings.timing.scheduledLaunchOffsetMs}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    timing: {
                      ...settings.timing,
                      scheduledLaunchOffsetMs: Number(e.target.value),
                    },
                  })
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-rose-500"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                默认 +{DEFAULT_TIMING_SETTINGS.scheduledLaunchOffsetMs}ms，避免因时钟误差早于服务器开抢时间而触发 15 秒冷却
              </p>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={settings.timing.fallbackToMonitor}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    timing: {
                      ...settings.timing,
                      fallbackToMonitor: e.target.checked,
                    },
                  })
                }
                className="rounded border-slate-300 text-rose-600 focus:ring-rose-500"
              />
              开抢未成功时自动转入「满员捡漏」模式
            </label>
          </div>

          {/* Vacancy Monitor */}
          <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 space-y-3">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-amber-800">
              <Radar className="w-4 h-4" />
              满员捡漏设置（独立间隔）
            </div>

            <div>
              <label className="block text-xs text-slate-700 mb-1">
                余票巡检间隔（秒，{TIMING_CONSTRAINTS.monitorPollIntervalSec.min}~{TIMING_CONSTRAINTS.monitorPollIntervalSec.max}s）
              </label>
              <input
                type="number"
                min={TIMING_CONSTRAINTS.monitorPollIntervalSec.min}
                max={TIMING_CONSTRAINTS.monitorPollIntervalSec.max}
                step={TIMING_CONSTRAINTS.monitorPollIntervalSec.step}
                value={settings.timing.monitorPollIntervalSec}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    timing: {
                      ...settings.timing,
                      monitorPollIntervalSec: Number(e.target.value),
                    },
                  })
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-amber-500"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                默认 {DEFAULT_TIMING_SETTINGS.monitorPollIntervalSec}s 检查一次余票
              </p>
            </div>

            <div>
              <label className="block text-xs text-slate-700 mb-1">
                发现余票后重复提交间隔（毫秒，{TIMING_CONSTRAINTS.monitorRetryIntervalMs.min}~{TIMING_CONSTRAINTS.monitorRetryIntervalMs.max}ms）
              </label>
              <input
                type="number"
                min={TIMING_CONSTRAINTS.monitorRetryIntervalMs.min}
                max={TIMING_CONSTRAINTS.monitorRetryIntervalMs.max}
                step={TIMING_CONSTRAINTS.monitorRetryIntervalMs.step}
                value={settings.timing.monitorRetryIntervalMs}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    timing: {
                      ...settings.timing,
                      monitorRetryIntervalMs: Number(e.target.value),
                    },
                  })
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-amber-500"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-700 mb-1">
                单轮最大重试次数（{TIMING_CONSTRAINTS.monitorMaxRetries.min}~{TIMING_CONSTRAINTS.monitorMaxRetries.max}次）
              </label>
              <input
                type="number"
                min={TIMING_CONSTRAINTS.monitorMaxRetries.min}
                max={TIMING_CONSTRAINTS.monitorMaxRetries.max}
                value={settings.timing.monitorMaxRetries}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    timing: {
                      ...settings.timing,
                      monitorMaxRetries: Number(e.target.value),
                    },
                  })
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-amber-500"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Notification Settings */}
      <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Bell className="w-4 h-4 text-rose-600" />
          <h2 className="text-sm font-semibold text-slate-900">通知设置（桌面弹窗 + 邮箱）</h2>
        </div>

        <div className="flex items-center justify-between bg-slate-50 rounded-xl px-4 py-3 border border-slate-100">
          <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.notification.desktopEnabled}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  notification: {
                    ...settings.notification,
                    desktopEnabled: e.target.checked,
                  },
                })
              }
              className="rounded border-slate-300 text-rose-600"
            />
            启用 Windows 桌面弹窗通知
          </label>
          <button
            type="button"
            onClick={() => void handleTestDesktop()}
            className="px-3 py-1 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            测试弹窗
          </button>
        </div>

        <div className="space-y-3 rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.notification.emailEnabled}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    notification: {
                      ...settings.notification,
                      emailEnabled: e.target.checked,
                    },
                  })
                }
                className="rounded border-slate-300 text-rose-600"
              />
              <Mail className="w-3.5 h-3.5 text-slate-500" />
              启用邮件通知（默认收件箱为 jAccount@sjtu.edu.cn）
            </label>
            <button
              type="button"
              onClick={() => void handleTestEmail()}
              disabled={testingEmail}
              className="px-3 py-1 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
            >
              {testingEmail ? '发送中...' : '测试发送'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="md:col-span-2">
              <label className="block text-slate-600 mb-1">收件邮箱</label>
              <input
                type="email"
                value={settings.notification.recipientEmail}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    notification: {
                      ...settings.notification,
                      recipientEmail: e.target.value,
                    },
                  })
                }
                placeholder={defaultEmail || 'example@sjtu.edu.cn'}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 outline-none focus:border-rose-500"
              />
            </div>

            <div>
              <label className="block text-slate-600 mb-1">SMTP 服务器</label>
              <input
                type="text"
                value={settings.notification.smtpHost}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    notification: {
                      ...settings.notification,
                      smtpHost: e.target.value,
                    },
                  })
                }
                placeholder="mail.sjtu.edu.cn"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 outline-none focus:border-rose-500"
              />
            </div>

            <div className="flex gap-2">
              <div className="flex-1">
                <label className="block text-slate-600 mb-1">端口</label>
                <input
                  type="number"
                  value={settings.notification.smtpPort}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      notification: {
                        ...settings.notification,
                        smtpPort: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 outline-none focus:border-rose-500"
                />
              </div>
              <label className="flex items-center gap-1.5 mt-5 cursor-pointer text-slate-700">
                <input
                  type="checkbox"
                  checked={settings.notification.smtpSecure}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      notification: {
                        ...settings.notification,
                        smtpSecure: e.target.checked,
                      },
                    })
                  }
                />
                SSL
              </label>
            </div>

            <div>
              <label className="block text-slate-600 mb-1">发件邮箱账号</label>
              <input
                type="text"
                value={settings.notification.smtpUser}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    notification: {
                      ...settings.notification,
                      smtpUser: e.target.value,
                    },
                  })
                }
                placeholder={defaultEmail || 'example@sjtu.edu.cn'}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 outline-none focus:border-rose-500"
              />
            </div>

            <div>
              <label className="block text-slate-600 mb-1">SMTP 密码 / 授权码（本地加密存储）</label>
              <input
                type="password"
                value={settings.notification.smtpPass}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    notification: {
                      ...settings.notification,
                      smtpPass: e.target.value,
                    },
                  })
                }
                placeholder="邮箱客户端授权码或密码"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 outline-none focus:border-rose-500"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Profile Template */}
      <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <div className="flex items-center gap-2">
          <UserCheck className="w-4 h-4 text-rose-600" />
          <h2 className="text-sm font-semibold text-slate-900">常用报名信息模板</h2>
        </div>
        <p className="text-xs text-slate-500">
          当活动包含自定义附加表单时，软件会自动按字段名称匹配并填入以下信息（您也可以在单个活动弹窗中单独覆盖）。
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {[
            { key: 'name', label: '姓名', placeholder: '真实姓名' },
            { key: 'studentId', label: '学号', placeholder: '例如 522030910000' },
            { key: 'college', label: '学院 / 单位', placeholder: '例如 电子信息与电气工程学院' },
            { key: 'phone', label: '手机号', placeholder: '常用联系电话' },
            { key: 'email', label: '邮箱', placeholder: defaultEmail || 'example@sjtu.edu.cn' },
            { key: 'wechat', label: '微信号', placeholder: '选填' },
          ].map((f) => (
            <div key={f.key}>
              <label className="block text-slate-600 mb-1">{f.label}</label>
              <input
                type="text"
                list={f.key === 'college' && colleges.length > 0 ? 'jwq-college-list-settings' : undefined}
                value={settings.profileTemplate[f.key as keyof AppSettings['profileTemplate']]}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    profileTemplate: {
                      ...settings.profileTemplate,
                      [f.key]: e.target.value,
                    },
                  })
                }
                placeholder={f.placeholder}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 outline-none focus:border-rose-500"
              />
              {f.key === 'college' && colleges.length > 0 && (
                <datalist id="jwq-college-list-settings">
                  {colleges.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              )}
            </div>
          ))}
          <div className="md:col-span-2">
            <label className="block text-slate-600 mb-1">默认备注 / 报名理由</label>
            <textarea
              rows={2}
              value={settings.profileTemplate.remark}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  profileTemplate: { ...settings.profileTemplate, remark: e.target.value },
                })
              }
              placeholder="如：对本活动非常感兴趣，保证准时参加。"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 outline-none focus:border-rose-500"
            />
          </div>
        </div>
      </section>

      {/* Tray behavior */}
      <section className="bg-white rounded-2xl border border-slate-200 p-5 flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">后台托盘运行</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            关闭主窗口时最小化到右下角系统托盘，确保定时开抢和捡漏任务持续执行
          </p>
        </div>
        <input
          type="checkbox"
          checked={settings.minimizeToTray}
          onChange={(e) => setSettings({ ...settings, minimizeToTray: e.target.checked })}
          className="w-4 h-4 rounded border-slate-300 text-rose-600 cursor-pointer"
        />
      </section>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={saving}
          className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-medium shadow-sm disabled:opacity-60 cursor-pointer"
        >
          <Save className="w-4 h-4" />
          {saving ? '保存中...' : '保存所有设置'}
        </button>
      </div>

      {/* About & Usage Tips */}
      <section className="bg-slate-100/80 rounded-2xl border border-slate-200 p-4 text-xs text-slate-600 space-y-1.5">
        <div className="font-semibold text-slate-800">关于交我抢 v1.0.0 与使用提示</div>
        <ul className="list-disc pl-4 space-y-1">
          <li>支持交我办/微信扫码登录、jAccount 账密+验证码登录，以及内置官方窗口兜底登录；所有凭据仅在本地加密保存。</li>
          <li>遇到活动开启滑块人机验证时，软件不会破解验证码，而是立即通过桌面弹窗和邮件提醒您打开官方报名页手动完成。</li>
          <li>服务端存在约 15 秒频率冷却限制，建议保留默认 +200ms 开抢延后偏移，确保第一枪稳稳命中开抢窗口。</li>
          <li>开启「后台托盘运行」后，关闭主窗口即可最小化至系统托盘持续挂机等待开抢与捡漏。</li>
        </ul>
      </section>
    </div>
  );
}
