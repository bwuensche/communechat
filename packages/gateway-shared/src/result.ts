// Shared Result type and constructors for service layer

export interface ServiceError<TCode extends string = string> {
  code: TCode;
  message: string;
  /**
   * Optional structured payload attached to the error. Route handlers that
   * special-case a code (e.g. `LOCK_HELD.holder`, `VERSION_CONFLICT.currentUpdatedAt`)
   * can narrow this via their own type assertions before spreading it into the
   * 409 body. Kept `unknown` to avoid coupling the shared shape to any one module.
   */
  data?: unknown;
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
  data?: unknown,
): Result<never, TCode> {
  return {
    ok: false,
    error: { code, message, ...(data !== undefined ? { data } : {}) },
  };
}
