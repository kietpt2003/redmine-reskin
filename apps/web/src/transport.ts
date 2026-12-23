import type { ApiError, AuthStatus, LoginInput } from '../../../packages/contracts/src';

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
