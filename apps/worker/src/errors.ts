import type { ApiError, ErrorCode } from '../../../packages/contracts/src/index.ts';
export const MESSAGES: Record<ErrorCode, string> = {
  INVALID_INPUT: 'Dữ liệu nhập không hợp lệ.',
  INVALID_CREDENTIALS: 'Tên đăng nhập hoặc mật khẩu Redmine không đúng.',
  SESSION_EXPIRED: 'Phiên Redmine đã hết hạn. Vui lòng đăng nhập lại.',
  PERMISSION_DENIED: 'Tài khoản không có quyền truy cập nội dung này.',
  TWO_FACTOR_REQUIRED: 'Tài khoản yêu cầu xác thực hai bước. Vui lòng dùng Redmine gốc.',
  UPSTREAM_UNAVAILABLE: 'Chưa kết nối được Redmine. Vui lòng thử lại.',
  UNEXPECTED_RESPONSE: 'Phản hồi Redmine chưa được hỗ trợ. Vui lòng mở Redmine gốc.',
  RATE_LIMITED: 'Có quá nhiều yêu cầu đăng nhập. Vui lòng chờ một phút.',
  INVALID_ORIGIN: 'Nguồn truy cập không hợp lệ. Vui lòng mở đúng địa chỉ ứng dụng.',
  VALIDATION_FAILED: 'Không lưu được dữ liệu. Kiểm tra các trường bắt buộc và workflow.',
  CONFLICT: 'Issue đã được người khác thay đổi. Mở lại để tải dữ liệu mới nhất.',
};
export const STATUS: Record<ErrorCode, number> = {
  INVALID_INPUT: 400,
  INVALID_CREDENTIALS: 401,
  SESSION_EXPIRED: 401,
  PERMISSION_DENIED: 403,
  TWO_FACTOR_REQUIRED: 422,
  UPSTREAM_UNAVAILABLE: 502,
  UNEXPECTED_RESPONSE: 502,
  RATE_LIMITED: 429,
  INVALID_ORIGIN: 403,
  VALIDATION_FAILED: 422,
  CONFLICT: 409,
};
export class Problem extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, message = MESSAGES[code]) {
    super(message);
    this.code = code;
  }
}
export function fail(code: ErrorCode, message?: string): never {
  throw new Problem(code, message);
}
export function json(body: unknown, status = 200, headers?: HeadersInit): Response {
  const safe = new Headers(headers);
  safe.set('Content-Type', 'application/json; charset=utf-8');
  safe.set('Cache-Control', 'no-store');
  safe.set('X-Content-Type-Options', 'nosniff');
  return new Response(JSON.stringify(body), { status, headers: safe });
}
export function errorResponse(error: unknown): Response {
  const problem = error instanceof Problem ? error : new Problem('UPSTREAM_UNAVAILABLE');
  const body: ApiError = { code: problem.code, message: problem.message };
  return json(
    body,
    STATUS[problem.code],
    problem.code === 'RATE_LIMITED' ? { 'Retry-After': '60' } : {},
  );
}
export function checkStatus(status: number): void {
  if (status >= 200 && status < 300) return;
  if (status === 401) fail('SESSION_EXPIRED');
  if (status === 403) fail('PERMISSION_DENIED');
  if (status === 409) fail('CONFLICT');
  if (status === 429) fail('RATE_LIMITED');
  fail(status >= 500 ? 'UPSTREAM_UNAVAILABLE' : 'UNEXPECTED_RESPONSE');
}
export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
export function exactKeys(
  value: unknown,
  allowed: string[],
): asserts value is Record<string, unknown> {
  if (!record(value) || Object.keys(value).some((key) => !allowed.includes(key)))
    fail('INVALID_INPUT');
}
export function positiveId(value: unknown): number {
  const id = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0 || id > 0xffff_ffff)
    fail('INVALID_INPUT', 'Mã issue/dự án không hợp lệ.');
  return id;
}
export async function requestJson(request: Request): Promise<unknown> {
  if (!request.headers.get('Content-Type')?.toLowerCase().includes('application/json'))
    fail('INVALID_INPUT');
  const text = await limitedText(request, 128 * 1024);
  try {
    return JSON.parse(text);
  } catch {
    return fail('INVALID_INPUT');
  }
}
export async function limitedText(input: Request | Response, max: number): Promise<string> {
  if (!input.body) return '';
  const reader = input.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        await reader.cancel();
        fail('UNEXPECTED_RESPONSE', 'Dữ liệu phản hồi vượt giới hạn cho phép.');
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}
