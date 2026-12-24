import type {
  FieldChange,
  Issue,
  IssueEditor,
  IssueField,
  IssueUpdate,
  SubtaskForm,
} from '../../../packages/contracts/src/index.ts';
import { fail, exactKeys, record } from './errors.ts';
import {
  document,
  elements,
  named,
  byId,
  attr,
  has,
  text,
  ancestors,
  type Element,
  type Node,
} from './html.ts';
export const TRACKER = 'issue[tracker_id]';
export const PARENT = 'issue[parent_issue_id]';
const fields = new Set([
  'subject',
  'description',
  'status_id',
  'done_ratio',
  'assigned_to_id',
  'priority_id',
  'start_date',
  'due_date',
  'estimated_hours',
  'notes',
  'category_id',
  'fixed_version_id',
]);
const labels: Record<string, string> = {
  subject: 'Tiêu đề',
  description: 'Mô tả',
  status_id: 'Status',
  done_ratio: 'Progress',
  assigned_to_id: 'Người phụ trách',
  priority_id: 'Ưu tiên',
  start_date: 'Ngày bắt đầu',
  due_date: 'Hạn hoàn thành',
  estimated_hours: 'Giờ dự kiến',
  notes: 'Ghi chú',
  category_id: 'Danh mục',
  fixed_version_id: 'Phiên bản',
};
const hasRequiredClass = (e: Element) => (attr(e, 'class') ?? '').split(/\s+/).includes('required');
/** `creating` also reads the tracker and the required marks of Redmine's new issue form. */
function parseFields(doc: Node, form: Element, creating: boolean): IssueField[] {
  const labelsById = new Map(
    elements(doc, (e) => e.tagName === 'label').map((e) => [attr(e, 'for'), e]),
  );
  const result: IssueField[] = [];
  for (const node of elements(form, (e) => ['input', 'select', 'textarea'].includes(e.tagName))) {
    const key = attr(node, 'name') ?? '';
    const short = /^issue\[([^\]]+)\]$/.exec(key)?.[1];
    if (!(
      (short && fields.has(short)) ||
      (creating && key === TRACKER) ||
      /^issue\[custom_field_values\]\[\d+\](\[\])?$/.test(key)
    ))
      continue;
    if (
      has(node, 'disabled') ||
      has(node, 'readonly') ||
      ancestors(node).some((e) => e.tagName === 'fieldset' && has(e, 'disabled'))
    )
      continue;
    const kind = node.tagName === 'input' ? (attr(node, 'type') ?? 'text') : node.tagName;
    if (node.tagName === 'input' && !['text', 'date', 'number', 'url', 'email'].includes(kind))
      continue;
    const options = elements(
      node,
      (e) =>
        e.tagName === 'option' &&
        !has(e, 'disabled') &&
        !ancestors(e).some((a) => a.tagName === 'optgroup' && has(a, 'disabled')),
    ).map((e) => ({ value: attr(e, 'value') ?? text(e), label: text(e).trim() }));
    const multiple = has(node, 'multiple');
    let values: string[];
    if (kind === 'select') {
      values = elements(node, (e) => e.tagName === 'option' && has(e, 'selected')).map(
        (e) => attr(e, 'value') ?? text(e),
      );
      if (!values.length && !multiple && options[0]) values = [options[0].value];
    } else values = [kind === 'textarea' ? text(node) : (attr(node, 'value') ?? '')];
    const label = labelsById.get(attr(node, 'id'));
    // Redmine marks required fields only in the label.
    const marked =
      creating && (short === 'subject' || (label && elements(label, hasRequiredClass).length > 0));
    result.push({
      key,
      label:
        text(label).trim().replace(/\*$/, '').trim() || labels[short ?? ''] || 'Trường tùy chỉnh',
      kind,
      multiple,
      required: marked || has(node, 'required') || hasRequiredClass(node),
      values,
      options,
    });
  }
  return result;
}
export function parseSubtask(html: string, parent: Issue): { form: SubtaskForm; token: string } {
  const doc = document(html);
  const form = byId(doc, 'issue-form');
  if (!form || form.tagName !== 'form')
    fail('PERMISSION_DENIED', 'Bạn không có quyền tạo issue trong dự án này.');
  const token = attr(named(form, 'authenticity_token'), 'value');
  const all = parseFields(doc, form, true);
  const tracker = all.find((f) => f.key === TRACKER);
  const trackerId = Number(tracker?.values[0]);
  if (!token || !tracker || !Number.isSafeInteger(trackerId) || trackerId <= 0)
    fail('UNEXPECTED_RESPONSE');
  const parentAllowed =
    elements(
      form,
      (e) =>
        e.tagName === 'input' &&
        attr(e, 'name') === PARENT &&
        !has(e, 'disabled') &&
        !has(e, 'readonly'),
    ).length > 0;
  return {
    form: {
      parent,
      parentAllowed,
      trackerId,
      trackers: tracker.options,
      fields: all.filter((f) => f !== tracker),
    },
    token,
  };
}
export function parseEditor(html: string, issue: Issue): { editor: IssueEditor; token: string } {
  const doc = document(html);
  const form = byId(doc, 'issue-form');
  if (!form || form.tagName !== 'form')
    fail('PERMISSION_DENIED', 'Bạn không có quyền sửa issue này.');
  const token = attr(named(form, 'authenticity_token'), 'value');
  const lock = attr(named(form, 'issue[lock_version]'), 'value');
  if (!token || lock === undefined) fail('UNEXPECTED_RESPONSE');
  const result = parseFields(doc, form, false);
  if (!result.length) fail('PERMISSION_DENIED');
  return { editor: { issue, lockVersion: lock, fields: result }, token };
}
export function validateUpdate(input: unknown, editor: IssueEditor): asserts input is IssueUpdate {
  exactKeys(input, ['lockVersion', 'changes']);
  if (typeof input.lockVersion !== 'string') fail('INVALID_INPUT');
  if (input.lockVersion !== editor.lockVersion) fail('CONFLICT');
  if (!Array.isArray(input.changes) || !input.changes.length) fail('INVALID_INPUT');
  validateFields(input.changes, editor.fields);
}
export function validateFields(
  changes: unknown,
  fields: IssueField[],
): asserts changes is FieldChange[] {
  if (!Array.isArray(changes) || changes.length > 100) fail('INVALID_INPUT');
  const seen = new Set();
  for (const change of changes) {
    exactKeys(change, ['key', 'values']);
    if (
      typeof change.key !== 'string' ||
      !Array.isArray(change.values) ||
      !change.values.every((v) => typeof v === 'string' && v.length <= 32000) ||
      seen.has(change.key)
    )
      fail('INVALID_INPUT');
    seen.add(change.key);
    const field = fields.find((f) => f.key === change.key);
    if (!field) fail('VALIDATION_FAILED', 'Trường không được phép sửa trong workflow hiện tại.');
    if (change.values.length > 100 || (!field.multiple && change.values.length !== 1))
      fail('INVALID_INPUT');
    if (field.required && (!change.values.length || change.values.every((v) => !v.trim())))
      fail('VALIDATION_FAILED');
    if (
      field.kind === 'select' &&
      change.values.some((v) => !field.options.some((o) => o.value === v))
    )
      fail('VALIDATION_FAILED', 'Giá trị không thuộc lựa chọn workflow cho phép.');
    if (
      change.key === 'issue[done_ratio]' &&
      change.values.some((v) => !/^\d+$/.test(v) || Number(v) > 100)
    )
      fail('VALIDATION_FAILED');
  }
}
export function validationMessage(html: string): string | undefined {
  const doc = document(html);
  const explanation = byId(doc, 'errorExplanation');
  const flash = byId(doc, 'flash_error');
  const message = [
    ...(explanation ? elements(explanation, (e) => e.tagName === 'li').map((e) => text(e)) : []),
    text(flash),
  ]
    .filter(Boolean)
    .join('; ');
  return message ? message.slice(0, 1500) : undefined;
}
export function normalizeIssue(value: unknown): Issue {
  if (
    !record(value) ||
    typeof value.id !== 'number' ||
    typeof value.subject !== 'string' ||
    typeof value.done_ratio !== 'number' ||
    !record(value.project) ||
    !record(value.status) ||
    !record(value.tracker)
  )
    fail('UNEXPECTED_RESPONSE');
  return {
    id: value.id,
    subject: value.subject,
    project: value.project as Issue['project'],
    status: value.status as Issue['status'],
    tracker: value.tracker as Issue['tracker'],
    done_ratio: value.done_ratio,
    assigned_to: (value.assigned_to ?? null) as Issue['assigned_to'],
    priority: (value.priority ?? null) as Issue['priority'],
    start_date: (value.start_date ?? null) as string | null,
    due_date: (value.due_date ?? null) as string | null,
    description: (value.description ?? null) as string | null,
  };
}
