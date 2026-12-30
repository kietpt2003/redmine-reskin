import type {
  AuthStatus,
  ExplorerQuery,
  LoginInput,
} from '../../../packages/contracts/src/index.ts';
import { Redmine, REDMINE_URL, type SessionData } from './redmine.ts';
import { RedmineApi } from './api.ts';
import { reportFilterOptions, reportOptions, timeReport } from './reports.ts';
import { teamEntries, teamIssues, teamOptions } from './team.ts';
import { projectTasks, taskFilterOptions, taskList, taskOptions } from './tasks.ts';
import {
  errorResponse,
  fail,
  json,
  positiveId,
  requestJson,
  exactKeys,
  Problem,
} from './errors.ts';
export interface Env {
  REDMINE_SESSIONS: DurableObjectNamespace;
  PUBLIC_ORIGIN: string;
  LOCAL_DEV?: string;
  TEST_REDMINE_ORIGIN?: string;
}
export const SESSION_TTL = 8 * 60 * 60 * 1000;
export function redmineBase(env: Env): string {
  if (!env.TEST_REDMINE_ORIGIN) return REDMINE_URL;
  // Only fixture tests with a loopback app can change the fixed company upstream.
  const app = new URL(env.PUBLIC_ORIGIN);
  const target = new URL(env.TEST_REDMINE_ORIGIN);
  if (
    env.LOCAL_DEV !== 'true' ||
    app.protocol !== 'http:' ||
    app.hostname !== '127.0.0.1' ||
    target.protocol !== 'http:' ||
    target.hostname !== '127.0.0.1' ||
    target.username ||
    target.password ||
    target.pathname !== '/' ||
    target.search ||
    target.hash
  )
    fail('INVALID_INPUT');
  return target.href;
}
export class RedmineSessionObject {
  private state: DurableObjectState;
  private env: Env;
  private tail: Promise<unknown> = Promise.resolve();
  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
  }
  fetch(request: Request): Promise<Response> {
    const result = this.tail.then(() => this.handle(request));
    this.tail = result.catch(() => {});
    return result;
  }
  alarm(): Promise<void> {
    // Queue expiry behind in-flight requests so they cannot re-save credentials after cleanup.
    const result = this.tail.then(() => this.clear());
    this.tail = result.catch(() => {});
    return result;
  }
  private async clear(): Promise<void> {
    await this.state.storage.deleteAll();
    await this.state.storage.deleteAlarm();
  }
  private async handle(request: Request): Promise<Response> {
    let client: Redmine | undefined;
    let session: SessionData | undefined;
    try {
      const url = new URL(request.url);
      if (url.pathname === '/internal/throttle') {
        const now = Date.now();
        let bucket = await this.state.storage.get<{ started: number; count: number }>('attempts');
        if (!bucket || now - bucket.started >= 60_000) bucket = { started: now, count: 0 };
        bucket.count++;
        await this.state.storage.put('attempts', bucket);
        await this.state.storage.setAlarm(bucket.started + 60_000);
        if (bucket.count > 10) fail('RATE_LIMITED');
        return json({ allowed: true });
      }
      if (url.pathname === '/internal/logout') {
        await this.clear();
        return json({ ok: true });
      }
      if (url.pathname === '/internal/login') {
        const input = await requestJson(request);
        exactKeys(input, ['username', 'password']);
        client = new Redmine(undefined, redmineBase(this.env));
        const profile = await client.login(input as LoginInput);
        const expiresAt = Date.now() + SESSION_TTL;
        await this.state.storage.put('session', client.snapshot(expiresAt));
        await this.state.storage.setAlarm(expiresAt);
        const status: AuthStatus = { profile, redmineUrl: REDMINE_URL };
        return json(status);
      }
      session = await this.state.storage.get<SessionData>('session');
      if (!session || session.expiresAt <= Date.now()) {
        await this.clear();
        fail('SESSION_EXPIRED');
      }
      client = new Redmine(session, redmineBase(this.env));
      const api = new RedmineApi(client);
      let result: unknown;
      if (url.pathname === '/api/auth/me' && request.method === 'GET')
        result = { profile: await client.profile(), redmineUrl: REDMINE_URL };
      else if (url.pathname === '/api/calendar' && request.method === 'GET')
        result = await api.calendar(url.searchParams.get('month') ?? '');
      else if (url.pathname === '/api/reports/time' && request.method === 'POST')
        result = await timeReport(client, await requestJson(request));
      else if (url.pathname === '/api/reports/time/options' && request.method === 'GET')
        result = await reportOptions(client);
      else if (url.pathname.startsWith('/api/reports/time/options/') && request.method === 'GET')
        result = await reportFilterOptions(client, url.pathname.split('/').at(-1)!);
      else if (url.pathname === '/api/team' && request.method === 'POST')
        result = await teamEntries(client, await requestJson(request));
      else if (url.pathname === '/api/team/options' && request.method === 'GET')
        result = await teamOptions(client);
      else if (url.pathname === '/api/team/issues' && request.method === 'POST')
        result = await teamIssues(client, await requestJson(request));
      else if (url.pathname === '/api/tasks' && request.method === 'POST')
        result = await taskList(client, await requestJson(request));
      else if (url.pathname === '/api/tasks/options' && request.method === 'GET')
        result = await taskOptions(client);
      else if (url.pathname.startsWith('/api/tasks/options/') && request.method === 'GET')
        result = await taskFilterOptions(client, url.pathname.split('/').at(-1)!);
      else if (url.pathname === '/api/projects' && request.method === 'GET')
        result = await api.projectList();
      else if (url.pathname === '/api/projects/tasks' && request.method === 'POST')
        result = await projectTasks(client, await requestJson(request));
      else if (url.pathname === '/api/projects/explorer' && request.method === 'GET') {
        const bool = (name: string) => {
          const value = url.searchParams.get(name);
          if (value !== null && !['true', 'false'].includes(value)) fail('INVALID_INPUT');
          return value === 'true';
        };
        const raw = url.searchParams.get('projectIds');
        const query: ExplorerQuery = {
          onlyMine: bool('onlyMine'),
          includeInactive: bool('includeInactive'),
          createdSince: url.searchParams.get('createdSince'),
          projectIds: raw === null ? null : raw.split(',').filter(Boolean).map(positiveId),
        };
        result = await api.explorer(query);
      } else {
        const match = /^\/api\/issues\/(\d+)(?:\/(editor|complete|time-log|subtasks))?$/.exec(
          url.pathname,
        );
        if (!match) return json({ code: 'INVALID_INPUT', message: 'API không tồn tại.' }, 404);
        const id = positiveId(match[1]);
        const action = match[2] ?? '';
        if (action === '' && request.method === 'GET') result = await api.issue(id);
        else if (action === '' && request.method === 'PATCH')
          result = await api.update(id, await requestJson(request));
        else if (action === 'editor' && request.method === 'GET') result = await api.editor(id);
        else if (action === 'complete' && request.method === 'POST')
          result = await api.complete(id);
        else if (action === 'time-log' && request.method === 'GET')
          result = await api.timeLogForm(id);
        else if (action === 'time-log' && request.method === 'POST')
          result = await api.logTime(id, await requestJson(request));
        else if (action === 'subtasks' && request.method === 'GET') {
          const tracker = url.searchParams.get('trackerId');
          result = await api.subtaskForm(id, tracker === null ? null : positiveId(tracker));
        } else if (action === 'subtasks' && request.method === 'POST')
          result = await api.createSubtask(id, await requestJson(request));
        else return json({ code: 'INVALID_INPUT', message: 'Phương thức không được hỗ trợ.' }, 405);
      }
      await this.state.storage.put('session', client.snapshot(session.expiresAt));
      return json(result);
    } catch (error) {
      if (error instanceof Problem && error.code === 'SESSION_EXPIRED') await this.clear();
      else if (client && session)
        await this.state.storage.put('session', client.snapshot(session.expiresAt));
      return errorResponse(error);
    }
  }
}
