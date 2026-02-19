// Shared permission utilities for Commune

// Re-export types
export type {
  PermissionError,
  PermissionResult,
  UserPermissions,
} from "./types";

// Re-export permission catalog
export {
  PERMISSION_CATALOG,
  PERMISSION_CATALOG_BY_KEY,
  getConfigurablePermissionsForScope,
  serializePermissionCatalog,
  serializePermissionCatalogEntry,
} from "./catalog";
export type {
  PermissionScope,
  PermissionCatalogDefinition,
  PermissionCatalogEntry,
  SerializedPermissionCatalogEntry,
} from "./catalog";

// Re-export pure utility functions
export {
  computePermissions,
  hasPermission,
  hasAnyPermission,
  hasAllPermissions,
  getHighestRolePosition,
  canManageRole,
} from "./utils";
