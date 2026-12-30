import type {
  ApiError,
  AuthStatus,
  LoginInput,
  CalendarMonth,
  FieldOption,
  ReportOptions,
  ReportQuery,
  TimeReport,
  Issue,
  IssueEditor,
  IssueUpdate,
  IssueSave,
  CompletionResult,
  TimeLogForm,
  TimeLogInput,
  TimeLogSave,
  ExplorerData,
  ExplorerQuery,
  ProjectItem,
  ProjectTaskQuery,
  SubtaskForm,
  SubtaskInput,
  SubtaskSave,
  TaskOptions,
  TaskPage,
  TaskQuery,
  TeamEntries,
  TeamQuery,
} from '../../../packages/contracts/src';

export type AuthTransport = {
  status(): Promise<AuthStatus>;
  login(input: LoginInput): Promise<AuthStatus>;
  logout(): Promise<AuthStatus>;
};

export function asApiError(error: unknown): ApiError {
  if (typeof error === 'object' && error !== null && 'code' in error && 'message' in error) {
    return error as ApiError;
  }
  return {
    code: 'UPSTREAM_UNAVAILABLE',
    message: 'Chưa kết nối được ứng dụng. Vui lòng kiểm tra mạng và thử lại.',
  };
}

async function request(
  path: string,
  input?: LoginInput | Record<string, never>,
): Promise<AuthStatus> {
  const response = await fetch(`/api/auth/${path}`, {
    method: input ? 'POST' : 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    ...(input
      ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }
      : {}),
  });
  let body: AuthStatus | ApiError;
  try {
    body = await response.json();
  } catch {
    throw asApiError(null);
  }
  if (!response.ok) {
    throw asApiError(body);
  }
  return body as AuthStatus;
}

async function native<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(command, args);
}

export const isDesktop = '__TAURI_INTERNALS__' in window;

export async function openRedmine(): Promise<void> {
  if (isDesktop) await native('open_redmine');
  else window.open('https://redmine.estuary.solutions/', '_blank', 'noopener,noreferrer');
}

/** Desktop only: the webview ignores target="_blank", so the default browser is opened natively. */
export const openIssue = (id: number) => native<void>('open_issue', { id });

export const openProject = (id: number) => native<void>('open_project', { id });
export const openNewSubtask = (projectId: number, parentId: number) =>
  native<void>('open_new_subtask', { projectId, parentId });

export const auth: AuthTransport = isDesktop
  ? {
      status: () => native('auth_status'),
      login: (input) => native('auth_login', { input }),
      logout: () => native('auth_logout'),
    }
  : {
      status: () => request('me'),
      login: (input) => request('login', input),
      logout: () => request('logout', {}),
    };

export type CalendarTransport = {
  month(month: string): Promise<CalendarMonth>;
  issue(id: number): Promise<Issue>;
  editor(id: number): Promise<IssueEditor>;
  update(id: number, input: IssueUpdate): Promise<IssueSave>;
  complete(id: number): Promise<CompletionResult>;
  timeLogForm(id: number): Promise<TimeLogForm>;
  logTime(id: number, input: TimeLogInput): Promise<TimeLogSave>;
};

async function calendarRequest<T>(
  path: string,
  method = 'GET',
  input?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    method,
    signal,
    credentials: 'same-origin',
    cache: 'no-store',
    ...(input === undefined
      ? {}
      : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }),
  });
  const body: unknown = await response.json().catch(() => {
    throw asApiError(null);
  });
  if (!response.ok) throw asApiError(body);
  return body as T;
}

export type ReportTransport = {
  options(): Promise<ReportOptions>;
  filterOptions(key: string): Promise<FieldOption[]>;
  generate(query: ReportQuery): Promise<TimeReport>;
};

export const reports: ReportTransport = isDesktop
  ? {
      options: () => native('report_options'),
      filterOptions: (key) => native('report_filter_options', { key }),
      generate: (query) => native('report_time', { query }),
    }
  : {
      options: () => calendarRequest('reports/time/options'),
      filterOptions: (key) => calendarRequest(`reports/time/options/${encodeURIComponent(key)}`),
      // Only reads; POST carries the nested filters.
      generate: (query) => calendarRequest('reports/time', 'POST', query),
    };

export type TaskTransport = {
  options(): Promise<TaskOptions>;
  filterOptions(key: string): Promise<FieldOption[]>;
  list(query: TaskQuery): Promise<TaskPage>;
};

export const tasks: TaskTransport = isDesktop
  ? {
      options: () => native('task_options'),
      filterOptions: (key) => native('task_filter_options', { key }),
      list: (query) => native('task_list', { query }),
    }
  : {
      options: () => calendarRequest('tasks/options'),
      filterOptions: (key) => calendarRequest(`tasks/options/${encodeURIComponent(key)}`),
      // Only reads; POST carries the nested filters.
      list: (query) => calendarRequest('tasks', 'POST', query),
    };

export type TeamTransport = {
  options(): Promise<TaskOptions>;
  entries(query: TeamQuery): Promise<TeamEntries>;
  /** At most 100 at a time; issues the account cannot see are missing. */
  issues(ids: number[]): Promise<Issue[]>;
};

export const team: TeamTransport = isDesktop
  ? {
      options: () => native('team_options'),
      entries: (query) => native('team_entries', { query }),
      issues: (ids) => native('team_issues', { query: { ids } }),
    }
  : {
      options: () => calendarRequest('team/options'),
      // Only reads; POST carries the nested filters.
      entries: (query) => calendarRequest('team', 'POST', query),
      issues: (ids) => calendarRequest('team/issues', 'POST', { ids }),
    };

export const calendar: CalendarTransport = isDesktop
  ? {
      month: (month) => native('calendar_month', { month }),
      issue: (id) => native('calendar_issue', { id }),
      editor: (id) => native('calendar_issue_editor', { id }),
      update: (id, input) => native('calendar_update_issue', { id, input }),
      complete: (id) => native('calendar_complete_issue', { id }),
      timeLogForm: (id) => native('calendar_time_log_form', { id }),
      logTime: (id, input) => native('calendar_log_time', { id, input }),
    }
  : {
      month: (month) => calendarRequest(`calendar?month=${encodeURIComponent(month)}`),
      issue: (id) => calendarRequest(`issues/${id}`),
      editor: (id) => calendarRequest(`issues/${id}/editor`),
      update: (id, input) => calendarRequest(`issues/${id}`, 'PATCH', input),
      complete: (id) => calendarRequest(`issues/${id}/complete`, 'POST', {}),
      timeLogForm: (id) => calendarRequest(`issues/${id}/time-log`),
      logTime: (id, input) => calendarRequest(`issues/${id}/time-log`, 'POST', input),
    };

export type SubtaskTransport = {
  /** Without a tracker, Redmine picks the project's first one. */
  form(parentId: number, trackerId: number | null): Promise<SubtaskForm>;
  create(parentId: number, input: SubtaskInput): Promise<SubtaskSave>;
};

export const subtasks: SubtaskTransport = isDesktop
  ? {
      form: (parentId, trackerId) => native('subtask_form', { parentId, trackerId }),
      create: (parentId, input) => native('subtask_create', { parentId, input }),
    }
  : {
      form: (parentId, trackerId) =>
        calendarRequest(
          `issues/${parentId}/subtasks${trackerId === null ? '' : `?trackerId=${trackerId}`}`,
        ),
      create: (parentId, input) => calendarRequest(`issues/${parentId}/subtasks`, 'POST', input),
    };

export type ProjectTransport = {
  list(signal: AbortSignal): Promise<ProjectItem[]>;
  tasks(query: ProjectTaskQuery, signal: AbortSignal): Promise<TaskPage>;
};

/** Small reads for one project at a time; loadExplorer below reads everything. */
export const projects: ProjectTransport = isDesktop
  ? {
      list: () => native('project_list'),
      tasks: (query) => native('project_tasks', { query }),
    }
  : {
      list: (signal) => calendarRequest('projects', 'GET', undefined, signal),
      // Only reads; POST keeps the searched text out of the URL.
      tasks: (query, signal) => calendarRequest('projects/tasks', 'POST', query, signal),
    };

/** Aborting stops the web request; on desktop a newer load replaces the running one. */
export function loadExplorer(query: ExplorerQuery, signal: AbortSignal): Promise<ExplorerData> {
  if (isDesktop) return native('explorer_load', { query });
  const params = new URLSearchParams({
    onlyMine: String(query.onlyMine),
    includeInactive: String(query.includeInactive),
  });
  if (query.createdSince) params.set('createdSince', query.createdSince);
  if (query.projectIds) params.set('projectIds', query.projectIds.join(','));
  return calendarRequest(`projects/explorer?${params}`, 'GET', undefined, signal);
}
