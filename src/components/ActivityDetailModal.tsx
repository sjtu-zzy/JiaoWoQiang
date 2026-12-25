import { useEffect, useState } from 'react';
import {
  X,
  RefreshCw,
  Calendar,
  MapPin,
  Users,
  ShieldAlert,
  ExternalLink,
  Zap,
  Radar,
  Play,
  AlertCircle,
} from 'lucide-react';
import type { ActivityDetail, AppSettings, TaskMode } from '../shared/types.ts';

function autoPrefillFromTemplate(
  label: string,
  key: string,
  settings: AppSettings,
): string {
  const t = settings.profileTemplate;
  const text = `${label} ${key}`.toLowerCase();
  if (/(学号|student[_\s]?id)/.test(text)) return t.studentId;
  if (/(姓名|name)/.test(text) && !/(活动|团队|队伍)/.test(text)) return t.name;
  if (/(学院|院系|college|department)/.test(text)) return t.college;
  if (/(手机|电话|phone|mobile|tel)/.test(text)) return t.phone;
  if (/(邮箱|email|mail)/.test(text)) return t.email;
  if (/(微信|wechat|wx)/.test(text)) return t.wechat;
  if (/(备注|说明|理由|remark|note)/.test(text)) return t.remark;
  return '';
}

export function ActivityDetailModal({
  activityId,
  onClose,
  onCreated,
}: {
  activityId: number;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [detail, setDetail] = useState<ActivityDetail | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [mode, setMode] = useState<TaskMode>('scheduled');
  const [college, setCollege] = useState('');
  const [colleges, setColleges] = useState<string[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    setError('');
    Promise.all([
      window.jwq.activity.detail(activityId),
      window.jwq.settings.get(),
      window.jwq.activity.colleges(),
    ]).then(([detailRes, s, collegeRes]) => {
      if (!mounted) return;
      setSettings(s);
      setCollege(s.profileTemplate.college || '');
      if (collegeRes.ok && collegeRes.data) {
        setColleges(collegeRes.data);
      }

      if (!detailRes.ok || !detailRes.data) {
        setError(detailRes.error || '无法读取活动详情');
        setLoading(false);
        return;
      }

      const d = detailRes.data;
      setDetail(d);
      const isFull = d.personNum > 0 && d.signedUpNum >= d.personNum;
      setMode(isFull ? 'monitor' : 'scheduled');

      const prefilled: Record<string, string> = {};
      for (const f of d.formDesign) {
        prefilled[f.key] = autoPrefillFromTemplate(f.label, f.key, s) || f.defaultValue || '';
      }
      setAnswers(prefilled);
      setLoading(false);
    });

    return () => {
      mounted = false;
    };
  }, [activityId]);

  const handleSubmit = async (triggerNow: boolean) => {
    if (!detail) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await window.jwq.tasks.create({
        activityId: detail.id,
        activityName: detail.name,
        sponsor: detail.sponsor,
        address: detail.address,
        method: detail.method,
        mode,
        registrationStart: detail.registrationStart ?? null,
        registrationEnd: detail.registrationEnd ?? null,
        activityStart: detail.startTime ?? null,
        needCaptcha: detail.needCaptcha,
        college,
        customFormAnswers: answers,
        rawFormDesign: detail.rawFormDesign,
        triggerNow,
      });
      if (res.ok) {
        onCreated();
      } else {
        setError(res.error || '创建任务失败');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <h2 className="text-base font-semibold text-slate-900 truncate">
            {detail ? detail.name : '加载活动详情...'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {loading ? (
            <div className="py-12 text-center text-slate-400 text-sm">
              <RefreshCw className="w-5 h-5 mx-auto mb-2 animate-spin text-rose-500" />
              正在获取活动详情与报名表单结构...
            </div>
          ) : error && !detail ? (
            <div className="flex items-center gap-2 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : detail ? (
            <>
              {error && (
                <div className="flex items-center gap-2 rounded-xl bg-rose-50 border border-rose-200 px-4 py-2.5 text-xs text-rose-700">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {/* Alerts */}
              {detail.signUpUrl && (
                <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-100 border border-slate-200 px-4 py-3 text-xs text-slate-700">
                  <span>该活动为外部链接报名，无法通过第二课堂统一接口自动提交。</span>
                  <button
                    type="button"
                    onClick={() => void window.jwq.shell.openExternal(detail.signUpUrl!)}
                    className="shrink-0 flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 text-white hover:bg-slate-900 cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    打开外链
                  </button>
                </div>
              )}

              {detail.inSignedUp && (
                <div className="flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-medium text-emerald-800">
                  <span>✓ 您已报名该活动，无需重复加入队列。</span>
                </div>
              )}

              {detail.needCaptcha && !detail.signUpUrl && (
                <div className="flex items-start gap-2.5 rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-800">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                  <div className="space-y-1">
                    <div className="font-semibold">该活动开启了滑块人机验证</div>
                    <div>
                      加入任务后，到点或监控到有余票时，软件将立即弹出桌面通知并发送邮件提醒，不会尝试破解验证码，届时请点击「打开官方报名页」手动完成验证。
                    </div>
                  </div>
                </div>
              )}

              {/* Metadata */}
              <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 rounded-xl p-4 border border-slate-100">
                <div className="flex items-center gap-2 text-slate-700">
                  <Users className="w-4 h-4 text-slate-400 shrink-0" />
                  <span className="truncate">主办：{detail.sponsor || '未知'}</span>
                </div>
                <div className="flex items-center gap-2 text-slate-700">
                  <MapPin className="w-4 h-4 text-slate-400 shrink-0" />
                  <span className="truncate">地点：{detail.address || '见详情'}</span>
                </div>
                <div className="flex items-center gap-2 text-slate-700 col-span-2">
                  <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
                  <span>
                    报名时间：{detail.registrationStart || '未标注'} ~ {detail.registrationEnd || '未标注'}
                  </span>
                </div>
                <div className="text-slate-600">
                  方式：<span className="font-medium text-rose-700">{detail.method || '线上报名'}</span>
                </div>
                <div className="text-slate-600">
                  名额：
                  <span className="font-medium text-slate-800">
                    {detail.personNum > 0 ? `${detail.signedUpNum} / ${detail.personNum} 人` : '不限人数'}
                  </span>
                </div>
              </div>

              {!detail.signUpUrl && (
                <>
                  {/* Mode selection */}
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-slate-800">选择任务模式</label>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => setMode('scheduled')}
                        className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                          mode === 'scheduled'
                            ? 'border-rose-500 bg-rose-50/70 ring-1 ring-rose-500'
                            : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                          <Zap className="w-4 h-4 text-rose-600" />
                          定时开抢
                        </div>
                        <p className="text-[11px] text-slate-500 mt-1">
                          按服务器校准时间准点开抢，使用更短的重试间隔
                          {settings ? `（${settings.timing.scheduledRetryIntervalMs}ms × ${settings.timing.scheduledMaxRetries}次）` : ''}
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => setMode('monitor')}
                        className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                          mode === 'monitor'
                            ? 'border-amber-500 bg-amber-50/70 ring-1 ring-amber-500'
                            : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                          <Radar className="w-4 h-4 text-amber-600" />
                          满员捡漏
                        </div>
                        <p className="text-[11px] text-slate-500 mt-1">
                          周期性检测余票并自动提交
                          {settings ? `（每 ${settings.timing.monitorPollIntervalSec}s 检查，重试 ${settings.timing.monitorRetryIntervalMs}ms）` : ''}
                        </p>
                      </button>
                    </div>
                  </div>

                  {/* College & Custom form fields */}
                  <div className="space-y-3">
                    <label className="text-xs font-semibold text-slate-800 block">
                      报名表单信息（已按您的常用模板自动预填）
                    </label>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">学院 / 单位</label>
                      <input
                        type="text"
                        list="jwq-college-list-modal"
                        value={college}
                        onChange={(e) => setCollege(e.target.value)}
                        placeholder="如：电子信息与电气工程学院"
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-rose-500"
                      />
                      {colleges.length > 0 && (
                        <datalist id="jwq-college-list-modal">
                          {colleges.map((c) => (
                            <option key={c} value={c} />
                          ))}
                        </datalist>
                      )}
                    </div>

                    {detail.formDesign.length === 0 ? (
                      <div className="text-[11px] text-slate-400 bg-slate-50 rounded-xl px-3 py-2.5">
                        该活动未检测到额外的自定义表单字段。
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {detail.formDesign.map((field) => (
                          <div key={field.key}>
                            <label className="block text-[11px] text-slate-700 mb-1">
                              {field.label}
                              {field.required && <span className="text-rose-500 ml-0.5">*</span>}
                            </label>
                            {field.type === 'textarea' ? (
                              <textarea
                                rows={2}
                                value={answers[field.key] ?? ''}
                                onChange={(e) =>
                                  setAnswers((prev) => ({ ...prev, [field.key]: e.target.value }))
                                }
                                placeholder={field.placeholder}
                                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-rose-500"
                              />
                            ) : (field.type === 'select' || field.type === 'radio') && field.options ? (
                              <select
                                value={answers[field.key] ?? ''}
                                onChange={(e) =>
                                  setAnswers((prev) => ({ ...prev, [field.key]: e.target.value }))
                                }
                                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-rose-500"
                              >
                                <option value="">请选择...</option>
                                {field.options.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                type="text"
                                value={answers[field.key] ?? ''}
                                onChange={(e) =>
                                  setAnswers((prev) => ({ ...prev, [field.key]: e.target.value }))
                                }
                                placeholder={field.placeholder}
                                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-rose-500"
                              />
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </>
          ) : null}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() =>
              detail && void window.jwq.shell.openExternal(detail.officialDetailUrl)
            }
            disabled={!detail}
            className="flex items-center gap-1.5 text-xs text-slate-600 hover:text-slate-900 disabled:opacity-40 cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            打开官方详情页
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              取消
            </button>
            {detail && !detail.signUpUrl && (
              <>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSubmit(true)}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-xs font-medium text-white disabled:opacity-50 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  立即尝试报名
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSubmit(false)}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-xs font-medium text-white disabled:opacity-50 cursor-pointer"
                >
                  {submitting && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  加入自动报名队列
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
