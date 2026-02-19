// Result types for permission operations

export interface PermissionError {
  code: "NOT_MEMBER" | "PERMISSION_DENIED";
  message: string;
}

export type PermissionResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: PermissionError };

// User's complete permission context for a server
export interface UserPermissions {
  isMember: boolean;
  permissions: bigint;
  roleIds: string[];
  highestPosition: number;
}
