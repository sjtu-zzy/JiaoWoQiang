import type { FormFieldDescriptor, ProfileTemplate } from '../src/shared/types.ts';

function normalizeType(rawType: unknown): FormFieldDescriptor['type'] {
  const s = String(rawType ?? '').toLowerCase();
  if (s.includes('textarea') || s.includes('multi')) return 'textarea';
  if (s.includes('select') || s.includes('dropdown') || s.includes('pull')) return 'select';
  if (s.includes('radio') || s.includes('single')) return 'radio';
  if (s.includes('check')) return 'checkbox';
  if (s.includes('num') || s.includes('int')) return 'number';
  if (s.includes('phone') || s.includes('tel') || s.includes('mobile')) return 'phone';
  if (s.includes('email') || s.includes('mail')) return 'email';
  return 'text';
}

function normalizeOptions(rawOptions: unknown): Array<{ label: string; value: string }> | undefined {
  if (!Array.isArray(rawOptions) || rawOptions.length === 0) return undefined;
  return rawOptions
    .map((opt) => {
      if (typeof opt === 'string' || typeof opt === 'number') {
        return { label: String(opt), value: String(opt) };
      }
      if (opt && typeof opt === 'object') {
        const o = opt as Record<string, unknown>;
        const label = String(o.label ?? o.title ?? o.name ?? o.text ?? o.value ?? '');
        const value = String(o.value ?? o.id ?? o.key ?? label);
        return { label, value };
      }
      return null;
    })
    .filter((item): item is { label: string; value: string } => Boolean(item && item.label));
}

export function parseFormDesign(rawFormDesign: unknown): FormFieldDescriptor[] {
  let source: unknown = rawFormDesign;
  if (typeof source === 'string') {
    try {
      source = JSON.parse(source);
    } catch {
      return [];
    }
  }

  let items: unknown[] = [];
  if (Array.isArray(source)) {
    items = source;
  } else if (source && typeof source === 'object') {
    const obj = source as Record<string, unknown>;
    if (Array.isArray(obj.fields)) items = obj.fields;
    else if (Array.isArray(obj.list)) items = obj.list;
    else if (Array.isArray(obj.items)) items = obj.items;
    else if (Array.isArray(obj.form_design)) items = obj.form_design;
  }

  const descriptors: FormFieldDescriptor[] = [];
  items.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object') return;
    const f = entry as Record<string, unknown>;
    // Official FormContent.870c5e1d.js maps form_value keys by field.id and defaults by field.default_value
    const rawKey = f.id ?? f.key ?? f.prop ?? f.field ?? f.name ?? `field_${index}`;
    const label = String(f.label ?? f.title ?? f.name ?? f.desc ?? f.placeholder ?? rawKey).trim();
    const key = String(rawKey).trim();
    if (!key) return;

    const options = normalizeOptions(f.options ?? f.option ?? f.choices ?? f.values);
    const defaultValue =
      f.default_value !== undefined && f.default_value !== null
        ? String(f.default_value)
        : undefined;
    descriptors.push({
      key,
      label: label || key,
      type: normalizeType(f.type ?? f.component ?? f.widget ?? f.inputType),
      required: Boolean(f.required ?? f.is_required ?? f.must ?? false),
      placeholder: f.placeholder ? String(f.placeholder) : undefined,
      defaultValue,
      options,
      raw: f,
    });
  });

  return descriptors;
}

export function matchTemplateValue(label: string, key: string, template: ProfileTemplate): string {
  const text = `${label} ${key}`.toLowerCase();

  if (/(学号|student[_\s]?id|code|no\.)/.test(text) && template.studentId) {
    return template.studentId;
  }
  if (/(姓名|真实姓名|full[_\s]?name|name)/.test(text) && !/(活动|团队|队伍|项目)/.test(text) && template.name) {
    return template.name;
  }
  if (/(学院|院系|部门|college|department|school)/.test(text) && template.college) {
    return template.college;
  }
  if (/(手机|电话|联系方式|联系电话|phone|mobile|tel)/.test(text) && template.phone) {
    return template.phone;
  }
  if (/(邮箱|电子邮件|email|mail)/.test(text) && template.email) {
    return template.email;
  }
  if (/(微信|wechat|wx)/.test(text) && template.wechat) {
    return template.wechat;
  }
  if (/(备注|说明|留言|理由|原因|简介|remark|note|reason)/.test(text) && template.remark) {
    return template.remark;
  }
  return '';
}

export function buildFormValue(
  rawFormDesign: unknown,
  template: ProfileTemplate,
  overrides: Record<string, string> = {},
): Record<string, unknown> {
  const descriptors = parseFormDesign(rawFormDesign);
  const result: Record<string, unknown> = {};

  for (const field of descriptors) {
    if (Object.prototype.hasOwnProperty.call(overrides, field.key) && overrides[field.key] !== '') {
      result[field.key] = overrides[field.key];
      continue;
    }
    const matched = matchTemplateValue(field.label, field.key, template);
    if (matched) {
      result[field.key] = matched;
    } else if (field.defaultValue !== undefined && field.defaultValue !== '') {
      result[field.key] = field.defaultValue;
    } else if (field.options && field.options.length > 0 && field.required) {
      // Never invent arbitrary choices for required select/radio without user input;
      // leave empty so server validation reports it honestly unless user overrides.
      result[field.key] = '';
    } else {
      result[field.key] = '';
    }
  }

  // Include any extra manual overrides not explicitly listed in descriptors
  for (const [k, v] of Object.entries(overrides)) {
    if (!Object.prototype.hasOwnProperty.call(result, k)) {
      result[k] = v;
    }
  }

  return result;
}
