import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyDefaultEmailForAccount,
  clampTimingSettings,
  DEFAULT_SETTINGS,
  deriveSjtuEmail,
} from '../src/shared/defaults.ts';
import { buildFormValue, parseFormDesign } from '../electron/formFiller.ts';
import {
  buildActivityListSearchParams,
  extractDektCategories,
  parseRateLimitSeconds,
} from '../electron/activityApi.ts';
import { parseActivityTimeMs, RegistrationScheduler } from '../electron/scheduler.ts';
import type { ActivityDetail, AppSettings, SignUpTask, TaskLog } from '../src/shared/types.ts';

function makeDetail(overrides: Partial<ActivityDetail> = {}): ActivityDetail {
  return {
    id: 1001,
    name: '测试讲座活动',
    personNum: 100,
    signedUpNum: 10,
    inSignedUp: false,
    inCollection: false,
    inCalendar: false,
    cancelSignUp: true,
    needSignIn: true,
    needCaptcha: false,
    formDesign: [],
    rawFormDesign: [],
    officialDetailUrl: 'https://activity.sjtu.edu.cn/activity/detail/1001',
    officialSignUpUrl: 'https://activity.sjtu.edu.cn/activity/signUp/1001',
    ...overrides,
  };
}

function makeHarness(settingsOverride?: Partial<AppSettings['timing']>) {
  const savedTasks: { value: SignUpTask[] } = { value: [] };
  const savedLogs: { value: TaskLog[] } = { value: [] };
  const notifications: Array<{ title: string; body: string; openUrl?: string }> = [];
  const sleeps: number[] = [];

  const settings: AppSettings = {
    ...DEFAULT_SETTINGS,
    timing: {
      ...DEFAULT_SETTINGS.timing,
      ...(settingsOverride ?? {}),
    },
    profileTemplate: {
      name: '张三',
      studentId: '522030910001',
      college: '电子信息与电气工程学院',
      phone: '13800000000',
      email: 'zhangsan@sjtu.edu.cn',
      wechat: 'wx_zs',
      remark: '准时参加',
    },
  };

  const api = {
    getServerNowMs: () => Date.parse('2026-12-25T12:00:00+08:00'),
    getActivityDetail: async (_id: number) => makeDetail(),
    submitSignUp: async (_payload: { id: number; college: string; form_value: Record<string, unknown> }) => ({
      ok: true,
      message: '报名成功',
    }),
  };

  const scheduler = new RegistrationScheduler({
    api,
    notifier: {
      notifyAll: async (payload) => {
        notifications.push(payload);
        return {};
      },
    },
    getSettings: () => settings,
    loadTasks: () => savedTasks.value,
    saveTasks: (tasks) => {
      savedTasks.value = tasks;
    },
    loadLogs: () => savedLogs.value,
    saveLogs: (logs) => {
      savedLogs.value = logs;
    },
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });

  return { scheduler, api, settings, savedTasks, savedLogs, notifications, sleeps };
}

test('deriveSjtuEmail and applyDefaultEmailForAccount set <jaccount>@sjtu.edu.cn', () => {
  assert.equal(deriveSjtuEmail('zhangsan'), 'zhangsan@sjtu.edu.cn');
  assert.equal(deriveSjtuEmail('custom@example.com'), 'custom@example.com');
  assert.equal(deriveSjtuEmail('  '), '');

  const updated = applyDefaultEmailForAccount(DEFAULT_SETTINGS, 'lisi');
  assert.equal(updated.notification.recipientEmail, 'lisi@sjtu.edu.cn');
  assert.equal(updated.notification.smtpUser, 'lisi@sjtu.edu.cn');
  assert.equal(updated.profileTemplate.email, 'lisi@sjtu.edu.cn');

  // Does not overwrite user-customized recipientEmail
  const customized = applyDefaultEmailForAccount(
    {
      ...DEFAULT_SETTINGS,
      notification: { ...DEFAULT_SETTINGS.notification, recipientEmail: 'me@qq.com' },
    },
    'lisi',
  );
  assert.equal(customized.notification.recipientEmail, 'me@qq.com');
});

test('clampTimingSettings enforces separate bounds for scheduled and monitor modes', () => {
  const clamped = clampTimingSettings({
    scheduledRetryIntervalMs: 10, // below min 300
    scheduledMaxRetries: 999, // above max 50
    scheduledLaunchOffsetMs: 9999, // above max 3000
    monitorPollIntervalSec: 1, // below min 5
    monitorRetryIntervalMs: 100, // below min 500
    monitorMaxRetries: 100, // above max 20
  });
  assert.equal(clamped.scheduledRetryIntervalMs, 300);
  assert.equal(clamped.scheduledMaxRetries, 50);
  assert.equal(clamped.scheduledLaunchOffsetMs, 3000);
  assert.equal(clamped.monitorPollIntervalSec, 5);
  assert.equal(clamped.monitorRetryIntervalMs, 500);
  assert.equal(clamped.monitorMaxRetries, 20);

  const clampedLow = clampTimingSettings({ scheduledLaunchOffsetMs: -50 });
  assert.equal(clampedLow.scheduledLaunchOffsetMs, 0);
});

test('formFiller matches template fields and respects per-task overrides', () => {
  const rawSchema = [
    { key: 'user_name', label: '姓名', type: 'input', required: true },
    { key: 'stu_no', label: '学号', type: 'input', required: true },
    { key: 'mobile', label: '联系电话', type: 'phone', required: true },
    { key: 'mail', label: '电子邮箱', type: 'email', required: false },
    { key: 'note', label: '备注', type: 'textarea', required: false },
  ];
  const descriptors = parseFormDesign(rawSchema);
  assert.equal(descriptors.length, 5);
  assert.equal(descriptors[2].type, 'phone');

  const built = buildFormValue(rawSchema, {
    name: '张三',
    studentId: '522030910001',
    college: '电院',
    phone: '13800000000',
    email: 'zhangsan@sjtu.edu.cn',
    wechat: 'wx_zs',
    remark: '默认备注',
  }, {
    mobile: '13911112222', // override phone
  });

  assert.equal(built.user_name, '张三');
  assert.equal(built.stu_no, '522030910001');
  assert.equal(built.mobile, '13911112222');
  assert.equal(built.mail, 'zhangsan@sjtu.edu.cn');
  assert.equal(built.note, '默认备注');
});

test('scheduler uses shorter scheduledRetryIntervalMs separately from monitorRetryIntervalMs', async () => {
  const h = makeHarness({
    scheduledRetryIntervalMs: 550,
    scheduledMaxRetries: 3,
    fallbackToMonitor: false,
    monitorPollIntervalSec: 45,
    monitorRetryIntervalMs: 2600,
    monitorMaxRetries: 2,
  });

  let callCount = 0;
  h.api.submitSignUp = async () => {
    callCount += 1;
    return { ok: false, message: '服务器繁忙' };
  };

  // Test scheduled rush interval
  const rushTask = h.scheduler.createTask({
    activityId: 101,
    activityName: '抢票测试',
    mode: 'scheduled',
    registrationStart: '2026-12-25 12:00:00',
    registrationEnd: null,
    activityStart: null,
    needCaptcha: false,
    college: '电院',
    customFormAnswers: {},
  });
  h.scheduler.stop();

  await h.scheduler.executeTask(rushTask.id);
  assert.equal(callCount, 3);
  assert.deepEqual(h.sleeps, [550, 550]);
  assert.equal(h.savedTasks.value.find((t) => t.id === rushTask.id)?.status, 'failed');

  // Test monitor retry interval separately
  h.sleeps.length = 0;
  callCount = 0;
  const monTask = h.scheduler.createTask({
    activityId: 102,
    activityName: '捡漏测试',
    mode: 'monitor',
    registrationStart: null,
    registrationEnd: null,
    activityStart: null,
    needCaptcha: false,
    college: '电院',
    customFormAnswers: {},
  });
  h.scheduler.stop();

  await h.scheduler.executeTask(monTask.id);
  h.scheduler.stop();
  assert.equal(callCount, 2);
  assert.deepEqual(h.sleeps, [2600]);
  assert.equal(h.savedTasks.value.find((t) => t.id === monTask.id)?.status, 'monitoring');
});

test('scheduler switches scheduled task to manual_required and notifies when need_captcha is true', async () => {
  // Scenario 1: cached needCaptcha=true stops before submitting
  const h1 = makeHarness();
  let submitted = false;
  h1.api.getActivityDetail = async (id) => makeDetail({ id, needCaptcha: true });
  h1.api.submitSignUp = async () => {
    submitted = true;
    return { ok: true, message: 'ok' };
  };

  const cachedTask = h1.scheduler.createTask({
    activityId: 20549,
    activityName: '系统工程与创新范式',
    mode: 'scheduled',
    registrationStart: '2026-12-25 12:00:00',
    registrationEnd: null,
    activityStart: null,
    needCaptcha: true,
    college: '电院',
    customFormAnswers: {},
  });
  h1.scheduler.stop();

  await h1.scheduler.executeTask(cachedTask.id);
  assert.equal(submitted, false);
  assert.equal(h1.savedTasks.value.find((t) => t.id === cachedTask.id)?.status, 'manual_required');
  assert.equal(h1.notifications.length, 1);
  assert.match(h1.notifications[0].title, /需要手动验证报名/);

  // Scenario 2: direct submit discovers server-side needCaptcha=true dynamically
  const h2 = makeHarness();
  h2.api.submitSignUp = async () => ({ ok: false, needCaptcha: true, message: '请先完成滑块验证码' });
  const dynamicTask = h2.scheduler.createTask({
    activityId: 20550,
    activityName: '临时开启验证码活动',
    mode: 'scheduled',
    registrationStart: '2026-12-25 12:00:00',
    registrationEnd: null,
    activityStart: null,
    needCaptcha: false,
    college: '电院',
    customFormAnswers: {},
  });
  h2.scheduler.stop();

  await h2.scheduler.executeTask(dynamicTask.id);
  assert.equal(h2.savedTasks.value.find((t) => t.id === dynamicTask.id)?.status, 'manual_required');
  assert.equal(h2.notifications.length, 1);
  assert.match(h2.notifications[0].title, /需要手动验证报名/);
});

test('scheduler falls back from scheduled to monitor mode when fallbackToMonitor is enabled', async () => {
  const h = makeHarness({
    scheduledRetryIntervalMs: 400,
    scheduledMaxRetries: 2,
    fallbackToMonitor: true,
    monitorPollIntervalSec: 30,
  });
  h.api.submitSignUp = async () => ({ ok: false, quotaFull: true, message: '名额已满' });

  const task = h.scheduler.createTask({
    activityId: 301,
    activityName: '热门讲座',
    mode: 'scheduled',
    registrationStart: '2026-12-25 12:00:00',
    registrationEnd: null,
    activityStart: null,
    needCaptcha: false,
    college: '电院',
    customFormAnswers: {},
  });
  h.scheduler.stop();

  await h.scheduler.executeTask(task.id);
  h.scheduler.stop();
  const updated = h.savedTasks.value.find((t) => t.id === task.id);
  assert.equal(updated?.mode, 'monitor');
  assert.equal(updated?.status, 'monitoring');
});

test('parseActivityTimeMs parses CST strings without explicit timezone', () => {
  const ms = parseActivityTimeMs('2026-12-25 12:00:00');
  assert.equal(ms, Date.parse('2026-12-25T12:00:00+08:00'));
  assert.equal(parseActivityTimeMs(''), null);
});

test('extractDektCategories parses official index-based tree and flat parent_id fallback', () => {
  // Real index-based structure (mirrors Kt() in activity.sjtu.edu.cn frontend)
  const indexBased = [
    { id: 1, index: '0', path: 'academic', label: '交大之声', status: true },
    { id: 10, index: '0-0', label: '学术论坛', status: true },
    { id: 2, index: '1', path: 'dekt', label: '第二课堂', status: true },
    { id: 21, index: '1-1', label: '志愿公益', status: true },
    { id: 20, index: '1-0', label: '讲坛讲座', status: true },
    { id: 22, index: '1-2', label: '已禁用分类', status: false },
  ];
  assert.deepEqual(extractDektCategories(indexBased), [
    { id: 20, name: '讲坛讲座' },
    { id: 21, name: '志愿公益' },
  ]);

  // Flat parent_id fallback
  const flat = [
    { id: 1, parent_id: 0, label: '交大之声', status: true, sort: 1 },
    { id: 2, parent_id: 0, label: '第二课堂', status: true, sort: 2 },
    { id: 21, parent_id: 2, label: '志愿公益', status: true, sort: 2 },
    { id: 20, parent_id: 2, label: '讲坛讲座', status: true, sort: 1 },
    { id: 22, parent_id: 2, label: '已禁用分类', status: false, sort: 3 },
  ];
  assert.deepEqual(extractDektCategories(flat), [
    { id: 20, name: '讲坛讲座' },
    { id: 21, name: '志愿公益' },
  ]);
});

test('parseRateLimitSeconds extracts cooldown seconds from Chinese error messages', () => {
  assert.equal(parseRateLimitSeconds('请求频率过快，请 15 秒后重试'), 15);
  assert.equal(parseRateLimitSeconds('操作太频繁，30秒后重试'), 30);
  assert.equal(parseRateLimitSeconds('该活动当前不能报名'), null);
});

test('scheduler respects rate-limit cooldown without burning business retries', async () => {
  const h = makeHarness({
    scheduledRetryIntervalMs: 800,
    scheduledMaxRetries: 2,
    scheduledMaxDurationMin: 20,
    fallbackToMonitor: false,
  });

  let callCount = 0;
  h.api.submitSignUp = async () => {
    callCount += 1;
    if (callCount === 1) {
      return { ok: false, rateLimited: true, retryAfterSec: 15, message: '请求频率过快，请 15 秒后重试' };
    }
    return { ok: true, message: '报名成功' };
  };

  const task = h.scheduler.createTask({
    activityId: 501,
    activityName: '限流测试晚会',
    mode: 'scheduled',
    registrationStart: '2026-12-25 12:00:00',
    registrationEnd: null,
    activityStart: null,
    needCaptcha: false,
    college: '电院',
    customFormAnswers: {},
  });
  h.scheduler.stop();

  await h.scheduler.executeTask(task.id);
  assert.equal(callCount, 2);
  assert.deepEqual(h.sleeps, [15500]);
  assert.equal(h.savedTasks.value.find((t) => t.id === task.id)?.status, 'succeeded');
});

test('scheduler skips pre-submit detail GET in scheduled rush and persists past maxRetries on server timeouts', async () => {
  const h = makeHarness({
    scheduledRetryIntervalMs: 500,
    scheduledMaxRetries: 2,
    scheduledMaxDurationMin: 20,
    requestTimeoutMs: 8000,
    fallbackToMonitor: false,
  });

  let detailCalls = 0;
  let submitCalls = 0;
  h.api.getActivityDetail = async (id) => {
    detailCalls += 1;
    return makeDetail({ id, inSignedUp: false });
  };
  h.api.submitSignUp = async () => {
    submitCalls += 1;
    if (submitCalls <= 5) {
      return { ok: false, retryableNetworkError: true, message: '请求超时（>8s），已主动切断' };
    }
    return { ok: true, message: '报名成功' };
  };

  const task = h.scheduler.createTask({
    activityId: 502,
    activityName: '超大型跨年晚会',
    mode: 'scheduled',
    registrationStart: '2026-12-25 12:00:00',
    registrationEnd: null,
    activityStart: null,
    needCaptcha: false,
    college: '电院',
    customFormAnswers: {},
  });
  h.scheduler.stop();

  await h.scheduler.executeTask(task.id);
  assert.equal(submitCalls, 6);
  // Pre-submit detail GET skipped; 1 anti-missed-success check performed on 5th consecutive timeout
  assert.equal(detailCalls, 1);
  assert.equal(h.savedTasks.value.find((t) => t.id === task.id)?.status, 'succeeded');
});

test('buildActivityListSearchParams maps real SJTU activity filter params', () => {
  const openParams = buildActivityListSearchParams({
    page: 2,
    perPage: 9,
    categoryId: 20,
    statusFilter: 'open',
    keyword: ' 机器人 ',
    sortBy: 'time_desc',
    canApplyWithQuota: true,
  });
  assert.equal(openParams.get('activity_type_id'), '2');
  assert.equal(openParams.get('page'), '2');
  assert.equal(openParams.get('activity_child_type_id[0]'), '20');
  assert.equal(openParams.get('category_id'), null);
  assert.equal(openParams.get('query'), '机器人');
  assert.equal(openParams.get('keyword'), null);
  assert.equal(openParams.get('status[0]'), '2');
  assert.equal(openParams.get('time_sort'), 'signUp');
  assert.equal(openParams.get('can_apply_with_quota'), 'true');

  const upcomingParams = buildActivityListSearchParams({
    statusFilter: 'upcoming',
    sortBy: 'time_desc',
  });
  assert.equal(upcomingParams.get('status[0]'), '4');
  assert.equal(upcomingParams.get('time_sort'), 'asc');

  const quotaSortParams = buildActivityListSearchParams({
    sortBy: 'quota',
  });
  assert.equal(quotaSortParams.get('can_apply_with_quota'), 'true');
  assert.equal(quotaSortParams.get('sign_up_num_sort'), 'desc');
  assert.equal(quotaSortParams.get('time_sort'), null);
});

test('formFiller prioritizes field id over name and falls back to default_value', () => {
  const rawSchema = [
    { id: 'field_101', name: 'unused_name', label: '是否需要晚餐', default_value: '需要', required: false },
    { id: 'field_102', name: 'unused_name2', label: '真实姓名', default_value: '默认名', required: true },
  ];
  const descriptors = parseFormDesign(rawSchema);
  assert.equal(descriptors[0].key, 'field_101');
  assert.equal(descriptors[0].defaultValue, '需要');

  const built = buildFormValue(rawSchema, {
    name: '李四',
    studentId: '',
    college: '',
    phone: '',
    email: '',
    wechat: '',
    remark: '',
  });
  assert.equal(built.field_101, '需要');
  assert.equal(built.field_102, '李四');
});

test('scheduler.clearCompletedTasks removes only succeeded and failed tasks', async () => {
  const h = makeHarness({ fallbackToMonitor: false, scheduledMaxRetries: 1 });

  const waiting = h.scheduler.createTask({
    activityId: 901,
    activityName: '等待中活动',
    mode: 'scheduled',
    registrationStart: '2026-12-30 12:00:00',
    registrationEnd: null,
    activityStart: null,
    needCaptcha: false,
    college: '电院',
    customFormAnswers: {},
  });
  const okTask = h.scheduler.createTask({
    activityId: 902,
    activityName: '已成功活动',
    mode: 'scheduled',
    registrationStart: '2026-12-25 12:00:00',
    registrationEnd: null,
    activityStart: null,
    needCaptcha: false,
    college: '电院',
    customFormAnswers: {},
  });
  const failTask = h.scheduler.createTask({
    activityId: 903,
    activityName: '已失败活动',
    mode: 'scheduled',
    registrationStart: '2026-12-25 12:00:00',
    registrationEnd: null,
    activityStart: null,
    needCaptcha: false,
    college: '电院',
    customFormAnswers: {},
  });
  h.scheduler.stop();

  h.api.submitSignUp = async () => ({ ok: true, message: 'ok' });
  await h.scheduler.executeTask(okTask.id);
  h.api.submitSignUp = async () => ({ ok: false, ended: true, message: '已结束' });
  await h.scheduler.executeTask(failTask.id);

  const removed = h.scheduler.clearCompletedTasks();
  assert.equal(removed, 2);
  const remaining = h.scheduler.getTasks();
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].id, waiting.id);
});
