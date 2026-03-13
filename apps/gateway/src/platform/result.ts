// Shared Result type and constructors for service layer
// Replaces per-module XxxError/XxxResult definitions

export interface ServiceError<TCode extends string = string> {
  code: TCode;
  message: string;
}

export type Result<T, TCode extends string = string> =
  | { ok: true; value: T }
  | { ok: false; error: ServiceError<TCode> };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<TCode extends string>(
  code: TCode,
  message: string,
): Result<never, TCode> {
  return { ok: false, error: { code, message } };
}
