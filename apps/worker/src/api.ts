import type {
  CalendarMonth,
  TimeEntry,
  Issue,
  IssueEditor,
  IssueSave,
  CompletionResult,
  TimeLogForm,
  TimeLogSave,
  ExplorerData,
  ExplorerQuery,
  ProjectItem,
  ExplorerTask,
  SubtaskForm,
  SubtaskSave,
} from '../../../packages/contracts/src/index.ts';
import { Redmine } from './redmine.ts';
import {
  fail,
  checkStatus,
  exactKeys,
  record,
  positiveId,
  limitedText,
  Problem,
} from './errors.ts';
import {
  parseEditor,
  parseSubtask,
  validateFields,
  validateUpdate,
  validationMessage,
  normalizeIssue,
  PARENT,
  TRACKER,
} from './editor.ts';
import { document, named, elements, attr, has, text, loginForm } from './html.ts';

export function monthRange(month: string): [string, string] {
  if (!/^\d{4}-\d{2}$/.test(month)) fail('INVALID_INPUT', 'Tháng phải có định dạng YYYY-MM.');
  const [year, m] = month.split('-').map(Number);
  if (year < 1900 || year > 9999 || m < 1 || m > 12) fail('INVALID_INPUT');
  const days = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return [`${month}-01`, `${month}-${days}`];
}
export function validDate(date: unknown): date is string {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  try {
    const [from, to] = monthRange(date.slice(0, 7));
    return date >= from && date <= to;
  } catch {
    return false;
  }
}
export function timeEntry(value: unknown): TimeEntry {
  if (
    !record(value) ||
    !record(value.user) ||
    !record(value.project) ||
    typeof value.id !== 'number' ||
    typeof value.spent_on !== 'string' ||
    typeof value.hours !== 'number' ||
    !Number.isFinite(value.hours) ||
    value.hours < 0
  )
    fail('UNEXPECTED_RESPONSE');
  return {
    id: value.id,
    project: value.project as TimeEntry['project'],
    user: value.user as TimeEntry['user'],
    issue: (value.issue ?? null) as TimeEntry['issue'],
    hours: value.hours,
    spent_on: value.spent_on,
    comments: typeof value.comments === 'string' ? value.comments : '',
    activity: (value.activity ?? null) as TimeEntry['activity'],
  };
}
const explorerTask = (t: ExplorerTask): ExplorerTask => ({
  id: t.id,
  subject: t.subject,
  project: t.project,
  parent: t.parent ?? null,
  tracker: t.tracker,
  status: t.status,
  assigned_to: t.assigned_to ?? null,
  spent_hours: t.spent_hours ?? null,
});
const doneStatus = (issue: Issue) =>
  ['done', 'resolved'].includes(issue.status.name.trim().toLowerCase());
const complete = (issue: Issue) => doneStatus(issue) && issue.done_ratio === 100;

export class RedmineApi {
  readonly client: Redmine;
  constructor(client: Redmine) {
    this.client = client;
  }
  async collect<T>(path: string, key: string, filters: URLSearchParams): Promise<T[]> {
    const result: T[] = [];
    let offset = 0;
    while (true) {
      const url = this.client.endpoint(path);
      url.search = new URLSearchParams(filters).toString();
      url.searchParams.set('limit', '100');
      url.searchParams.set('offset', String(offset));
      const page = await this.client.json<Record<string, unknown>>(url);
      const items = page[key];
      if (
        !Array.isArray(items) ||
        !Number.isSafeInteger(page.total_count) ||
        Number(page.total_count) < 0 ||
        page.offset !== offset ||
        (!items.length && offset < Number(page.total_count))
      )
        fail('UNEXPECTED_RESPONSE');
      result.push(...(items as T[]));
      offset += items.length;
      if (offset >= Number(page.total_count)) return result;
      if (offset >= 100_000) fail('UPSTREAM_UNAVAILABLE', 'Dữ liệu quá lớn, hãy thu hẹp bộ lọc.');
    }
  }
  async calendar(month: string): Promise<CalendarMonth> {
    const [from, to] = monthRange(month);
    const user = await this.client.profile();
    const raw = await this.collect<unknown>(
      'time_entries.json',
      'time_entries',
      new URLSearchParams({ user_id: String(user.id), from, to, sort: 'spent_on:asc,id:asc' }),
    );
    const seen = new Set<number>();
    const entries = raw
      .map(timeEntry)
      .filter(
        (e) =>
          e.user.id === user.id &&
          e.spent_on >= from &&
          e.spent_on <= to &&
          !seen.has(e.id) &&
          Boolean(seen.add(e.id)),
      );
    return { month, entries };
  }
  async issue(id: number): Promise<Issue> {
    positiveId(id);
    const result = await this.client.json<{ issue: unknown }>(`issues/${id}.json`);
    const issue = normalizeIssue(result.issue);
    if (issue.id !== id) fail('UNEXPECTED_RESPONSE');
    return issue;
  }
  async editable(id: number) {
    const issue = await this.issue(id);
    return parseEditor(await this.client.html(`issues/${id}/edit`), issue);
  }
  async editor(id: number): Promise<IssueEditor> {
    return (await this.editable(id)).editor;
  }
  async update(id: number, input: unknown): Promise<IssueSave> {
    return this.save(id, input, await this.editable(id));
  }
  private async save(
    id: number,
    input: unknown,
    editable: Awaited<ReturnType<RedmineApi['editable']>>,
  ): Promise<IssueSave> {
    validateUpdate(input, editable.editor);
    const body = new URLSearchParams({
      _method: 'put',
      authenticity_token: editable.token,
      'issue[lock_version]': input.lockVersion,
    });
    for (const change of input.changes) {
      if (!change.values.length) body.append(change.key, '');
      for (const value of change.values) body.append(change.key, value);
    }
    const endpoint = this.client.endpoint(`issues/${id}`);
    const response = await this.client.send(endpoint, {
      method: 'POST',
      headers: {
        Origin: this.client.base.origin,
        Referer: this.client.endpoint(`issues/${id}/edit`).href,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });
    if (response.status === 409) fail('CONFLICT');
    if ([302, 303].includes(response.status)) {
      const next = this.client.redirect(endpoint, response);
      await response.body?.cancel();
      if (next.pathname.replace(/\/$/, '') === '/login') fail('SESSION_EXPIRED');
      if (next.pathname.replace(/\/$/, '') !== `/issues/${id}`) fail('UNEXPECTED_RESPONSE');
    } else {
      if (response.status === 422 || (response.status >= 200 && response.status < 300)) {
        const html = await limitedText(response, 2 * 1024 * 1024);
        if (loginForm(document(html))) fail('SESSION_EXPIRED');
        fail('VALIDATION_FAILED', validationMessage(html));
      }
      checkStatus(response.status);
      fail('UNEXPECTED_RESPONSE');
    }
    try {
      return { issue: await this.issue(id), refreshRequired: false };
    } catch {
      return { issue: null, refreshRequired: true };
    }
  }
  async complete(id: number): Promise<CompletionResult> {
    const issue = await this.issue(id);
    if (complete(issue)) return { issue, updated: false, warning: null };
    const editable = await this.editable(id);
    const latest = editable.editor.issue;
    const changes: { key: string; values: string[] }[] = [];
    if (!doneStatus(latest)) {
      const field = editable.editor.fields.find((f) => f.key === 'issue[status_id]');
      const target = ['done', 'resolved'].flatMap(
        (name) => field?.options.filter((o) => o.label.trim().toLowerCase() === name) ?? [],
      )[0];
      if (!target)
        fail('VALIDATION_FAILED', 'Workflow của issue không cho phép chuyển sang Done/Resolved.');
      changes.push({ key: 'issue[status_id]', values: [target.value] });
    }
    if (latest.done_ratio !== 100) changes.push({ key: 'issue[done_ratio]', values: ['100'] });
    if (!changes.length) return { issue: latest, updated: false, warning: null };
    const saved = await this.save(
      id,
      { lockVersion: editable.editor.lockVersion, changes },
      editable,
    );
    return {
      issue: saved.issue,
      updated: true,
      warning: saved.issue
        ? complete(saved.issue)
          ? null
          : 'Đã lưu nhưng status/progress trả về chưa là Done/Resolved và 100%.'
        : 'Đã lưu nhưng chưa tải lại được issue; tải lại để xác minh trước khi thao tác tiếp.',
    };
  }
  async timeLogForm(id: number): Promise<TimeLogForm> {
    positiveId(id);
    const doc = document(await this.client.html(`issues/${id}/time_entries/new`));
    const select = named(doc, 'time_entry[activity_id]');
    if (!select) fail('UNEXPECTED_RESPONSE');
    const options = elements(
      select,
      (e) => e.tagName === 'option' && !has(e, 'disabled') && /^\d+$/.test(attr(e, 'value') ?? ''),
    );
    if (!options.length) fail('VALIDATION_FAILED', 'Dự án chưa có hoạt động nào để log time.');
    return {
      activities: options.map((o) => ({ value: attr(o, 'value')!, label: text(o).trim() })),
      defaultActivity:
        attr(
          options.find((o) => has(o, 'selected')),
          'value',
        ) ?? null,
    };
  }
  async logTime(id: number, input: unknown): Promise<TimeLogSave> {
    positiveId(id);
    exactKeys(input, ['spentOn', 'hours', 'activityId', 'comments']);
    if (
      !validDate(input.spentOn) ||
      typeof input.hours !== 'number' ||
      !Number.isFinite(input.hours) ||
      input.hours <= 0 ||
      input.hours > 24 ||
      typeof input.comments !== 'string' ||
      [...input.comments].length > 1024
    )
      fail('INVALID_INPUT', 'Ngày, số giờ hoặc ghi chú log time không hợp lệ.');
    const activityId = positiveId(input.activityId);
    const response = await this.client.postJson('time_entries.json', {
      time_entry: {
        issue_id: id,
        spent_on: input.spentOn,
        hours: input.hours,
        activity_id: activityId,
        comments: input.comments.trim(),
      },
    });
    if (response.status === 201) {
      try {
        const body = JSON.parse(await limitedText(response, 2 * 1024 * 1024));
        return { entry: timeEntry(body.time_entry) };
      } catch {
        return { entry: null };
      }
    }
    if (response.status === 422) {
      let message: string | undefined;
      try {
        const body = JSON.parse(await limitedText(response, 2 * 1024 * 1024));
        message = Array.isArray(body.errors)
          ? body.errors
              .filter((e: unknown) => typeof e === 'string')
              .join('; ')
              .slice(0, 1500)
          : undefined;
      } catch {}
      fail('VALIDATION_FAILED', message);
    }
    checkStatus(response.status);
    return fail('UNEXPECTED_RESPONSE');
  }
  private async newSubtask(parentId: number, trackerId: number | null) {
    const parent = await this.issue(parentId);
    const query = new URLSearchParams({ [PARENT]: String(parentId) });
    // Without a tracker, Redmine picks the project's first one.
    if (trackerId !== null) query.set(TRACKER, String(trackerId));
    return parseSubtask(
      await this.client.html(`projects/${parent.project.id}/issues/new?${query}`),
      parent,
    );
  }
  async subtaskForm(parentId: number, trackerId: number | null): Promise<SubtaskForm> {
    return (await this.newSubtask(parentId, trackerId)).form;
  }
  /** Sent once and never retried: a repeated request would create a second issue. */
  async createSubtask(parentId: number, input: unknown): Promise<SubtaskSave> {
    exactKeys(input, ['trackerId', 'changes']);
    const trackerId = positiveId(input.trackerId);
    const { changes } = input;
    const { form, token } = await this.newSubtask(parentId, trackerId);
    if (form.trackerId !== trackerId)
      fail('VALIDATION_FAILED', 'Tracker này không dùng được trong dự án.');
    // Redmine silently drops a parent it does not accept and creates a top-level issue.
    if (!form.parentAllowed)
      fail('VALIDATION_FAILED', 'Tracker này không cho phép đặt issue cha. Hãy chọn tracker khác.');
    validateFields(changes, form.fields);
    const body = new URLSearchParams({
      authenticity_token: token,
      [TRACKER]: String(trackerId),
      [PARENT]: String(parentId),
    });
    for (const field of form.fields) {
      const values = changes.find((c) => c.key === field.key)?.values ?? field.values;
      if (field.required && values.every((v) => !v.trim()))
        fail('VALIDATION_FAILED', 'Vui lòng điền đủ các trường bắt buộc.');
      for (const value of values.length ? values : ['']) body.append(field.key, value);
    }
    const project = form.parent.project.id;
    const endpoint = this.client.endpoint(`projects/${project}/issues`);
    const response = await this.client.send(endpoint, {
      method: 'POST',
      headers: {
        Origin: this.client.base.origin,
        Referer: this.client.endpoint(`projects/${project}/issues/new`).href,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });
    if (![302, 303].includes(response.status)) {
      // Redmine shows its form again, with HTTP 200 or 422, when validation fails.
      if (response.status === 422 || (response.status >= 200 && response.status < 300)) {
        const html = await limitedText(response, 2 * 1024 * 1024);
        if (loginForm(document(html))) fail('SESSION_EXPIRED');
        fail('VALIDATION_FAILED', validationMessage(html));
      }
      checkStatus(response.status);
      fail('UNEXPECTED_RESPONSE');
    }
    const path = this.client.redirect(endpoint, response).pathname.replace(/\/$/, '');
    await response.body?.cancel();
    if (path === '/login') fail('SESSION_EXPIRED');
    const created = /^\/issues\/(\d+)$/.exec(path);
    if (!created) fail('UNEXPECTED_RESPONSE');
    const id = positiveId(created[1]);
    try {
      const { issue } = await this.client.json<{ issue: ExplorerTask }>(`issues/${id}.json`);
      normalizeIssue(issue);
      return { id, task: issue.id === id ? explorerTask(issue) : null };
    } catch {
      return { id, task: null };
    }
  }
  private async projects(status: string): Promise<ProjectItem[]> {
    const raw = await this.collect<ProjectItem>(
      'projects.json',
      'projects',
      new URLSearchParams({ status }),
    );
    return raw.map((p) => ({
      id: p.id,
      name: p.name,
      parent: p.parent ? { id: p.parent.id } : null,
      status: p.status ?? null,
    }));
  }
  /** Only the active projects: one request for every 100 of them, and no issues. */
  async projectList(): Promise<ProjectItem[]> {
    return [...new Map((await this.projects('1')).map((p) => [p.id, p])).values()];
  }
  async explorer(query: ExplorerQuery): Promise<ExplorerData> {
    if (query.createdSince !== null && !validDate(query.createdSince))
      fail('INVALID_INPUT', 'Ngày lọc không hợp lệ.');
    if (
      query.projectIds &&
      (query.projectIds.length > 500 ||
        query.projectIds.some((id) => !Number.isSafeInteger(id) || id <= 0))
    )
      fail('INVALID_INPUT');
    if (query.projectIds?.length === 0) return { projects: [], tasks: [] };
    const statuses = query.includeInactive || query.projectIds !== null ? ['1', '5', '9'] : ['1'];
    let projects: ProjectItem[] = [];
    for (const status of statuses) {
      try {
        projects.push(...(await this.projects(status)));
      } catch (error) {
        if (
          status === '1' ||
          !(error instanceof Problem) ||
          !['PERMISSION_DENIED', 'UNEXPECTED_RESPONSE'].includes(error.code)
        )
          throw error;
      }
    }
    projects = [...new Map(projects.map((p) => [p.id, p])).values()];
    if (query.projectIds) {
      const selected = new Set(query.projectIds);
      let expanded = true;
      while (expanded) {
        expanded = false;
        for (const p of projects)
          if (p.parent && selected.has(p.parent.id) && !selected.has(p.id)) {
            selected.add(p.id);
            expanded = true;
          }
      }
      projects = projects.filter((p) => selected.has(p.id));
    }
    if (!query.includeInactive)
      projects = projects.filter((p) => p.status === null || p.status === 1);
    const groups: ProjectItem[][] =
      query.includeInactive && query.projectIds === null
        ? [[]]
        : Array.from({ length: Math.ceil(projects.length / 100) }, (_, i) =>
            projects.slice(i * 100, i * 100 + 100),
          );
    let tasks: ExplorerTask[] = [];
    for (const group of groups) {
      const filters = new URLSearchParams({ set_filter: '1', sort: 'id:desc' });
      const filter = (name: string, op: string, values: string[]) => {
        filters.append('f[]', name);
        filters.append(`op[${name}]`, op);
        for (const v of values) filters.append(`v[${name}][]`, v);
      };
      filter('status_id', '*', []);
      if (group.length)
        filter(
          'project_id',
          '=',
          group.map((p) => String(p.id)),
        );
      if (query.onlyMine) filter('assigned_to_id', '=', ['me']);
      if (query.createdSince) filter('created_on', '>=', [query.createdSince]);
      tasks.push(
        ...(await this.collect<ExplorerTask>('issues.json', 'issues', filters)).map(explorerTask),
      );
    }
    tasks = [...new Map(tasks.map((t) => [t.id, t])).values()];
    return { projects, tasks };
  }
}
