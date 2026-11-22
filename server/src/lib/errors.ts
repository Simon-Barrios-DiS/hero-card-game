import type { Context } from 'hono';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message: string, code = 'bad_request', details?: unknown) =>
  new ApiError(400, code, message, details);

export const unauthorized = (message = 'Sesión no válida o expirada.') =>
  new ApiError(401, 'unauthorized', message);

export const forbidden = (message: string) => new ApiError(403, 'forbidden', message);

export const notFound = (message = 'Recurso no encontrado.') =>
  new ApiError(404, 'not_found', message);

export const conflict = (message: string, code = 'conflict') =>
  new ApiError(409, code, message);

export interface ApiSuccess<T> {
  ok: true;
  data: T;
}

export interface ApiFailure {
  ok: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export type ApiResponse<T> = ApiSuccess<T> | ApiFailure;

export function ok<T>(c: Context, data: T, status: 200 | 201 = 200) {
  return c.json<ApiSuccess<T>>({ ok: true, data }, status);
}

export function fail(
  c: Context,
  status: number,
  code: string,
  message: string,
  details?: unknown,
) {
  return c.json<ApiFailure>({ ok: false, error: { code, message, details } }, status as 400);
}
