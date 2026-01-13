// Shared permission utilities for Commune

// Re-export types
export type { PermissionError, PermissionResult, UserPermissions } from './types';

// Re-export pure utility functions
export {
  computePermissions,
  hasPermission,
  hasAnyPermission,
  hasAllPermissions,
  getHighestRolePosition,
  canManageRole,
} from './utils';
