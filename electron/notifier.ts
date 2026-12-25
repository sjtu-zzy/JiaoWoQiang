import { Notification, shell } from 'electron';
import nodemailer from 'nodemailer';
import type { NotificationSettings } from '../src/shared/types.ts';

export interface NotifyPayload {
  title: string;
  body: string;
  openUrl?: string;
}

export class NotificationService {
  private getSettings: () => NotificationSettings;
  private onFocusWindow: () => void;

  constructor(
    getSettings: () => NotificationSettings,
    onFocusWindow: () => void,
  ) {
    this.getSettings = getSettings;
    this.onFocusWindow = onFocusWindow;
  }

  sendDesktop(payload: NotifyPayload, force = false): { ok: boolean; error?: string } {
    const settings = this.getSettings();
    if (!force && !settings.desktopEnabled) return { ok: true };

    try {
      if (!Notification.isSupported()) {
        return { ok: false, error: '当前系统不支持桌面通知' };
      }
      const n = new Notification({
        title: payload.title,
        body: payload.body,
        silent: false,
      });
      n.on('click', () => {
        if (payload.openUrl) {
          void shell.openExternal(payload.openUrl);
        } else {
          this.onFocusWindow();
        }
      });
      n.show();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async sendEmail(
    payload: NotifyPayload,
    override?: Partial<NotificationSettings>,
    force = false,
  ): Promise<{ ok: boolean; error?: string }> {
    const settings: NotificationSettings = {
      ...this.getSettings(),
      ...(override ?? {}),
    };
    if (!force && !settings.emailEnabled) return { ok: true };

    const recipient = settings.recipientEmail.trim();
    if (!recipient) return { ok: false, error: '未填写收件邮箱' };
    if (!settings.smtpHost.trim() || !settings.smtpUser.trim() || !settings.smtpPass) {
      return { ok: false, error: '邮件通知配置不完整（需填写 SMTP 主机、账号和密码/授权码）' };
    }

    try {
      const transporter = nodemailer.createTransport({
        host: settings.smtpHost.trim(),
        port: Number(settings.smtpPort) || 465,
        secure: Boolean(settings.smtpSecure),
        auth: {
          user: settings.smtpUser.trim(),
          pass: settings.smtpPass,
        },
        connectionTimeout: 12000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
      });

      const htmlBody = [
        `<div style="font-family: 'Microsoft YaHei', Arial, sans-serif; line-height: 1.6; color: #1e293b;">`,
        `<h3 style="color: #be123c; margin-bottom: 8px;">${escapeHtml(payload.title)}</h3>`,
        `<p style="white-space: pre-wrap; margin: 0 0 12px 0;">${escapeHtml(payload.body)}</p>`,
        payload.openUrl
          ? `<p><a href="${escapeHtml(payload.openUrl)}" style="display:inline-block;padding:8px 14px;background:#be123c;color:#fff;text-decoration:none;border-radius:6px;">前往官方活动页面</a></p>`
          : '',
        `<hr style="border:none;border-top:1px solid #e2e8f0;margin:16px 0;" />`,
        `<small style="color:#64748b;">由「交我抢」第二课堂助手发送 · ${new Date().toLocaleString('zh-CN')}</small>`,
        `</div>`,
      ].join('');

      await transporter.sendMail({
        from: `"交我抢助手" <${settings.smtpUser.trim()}>`,
        to: recipient,
        subject: `[交我抢] ${payload.title}`,
        text: `${payload.body}${payload.openUrl ? `\n\n活动链接：${payload.openUrl}` : ''}`,
        html: htmlBody,
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async notifyAll(payload: NotifyPayload): Promise<{ desktopError?: string; emailError?: string }> {
    const dRes = this.sendDesktop(payload);
    const eRes = await this.sendEmail(payload);
    return {
      desktopError: dRes.ok ? undefined : dRes.error,
      emailError: eRes.ok ? undefined : eRes.error,
    };
  }
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
