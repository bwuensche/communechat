// Permission grid component for role editing (F005)

import { useCallback, useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import {
  PERMISSIONS,
  getPermissionBit,
  getPermissionGroupsByScope,
  hasPermission,
  setPermission,
  useRolesStore,
} from "../../../stores/roles";
import styles from "./PermissionGrid.module.css";

interface PermissionGridProps {
  permissions: bigint;
  onChange: (permissions: bigint) => void;
  disabledPermissions?: bigint;
  readOnly?: boolean;
}

export function PermissionGrid({
  permissions,
  onChange,
  disabledPermissions = 0n,
  readOnly = false,
}: PermissionGridProps) {
  const { permissionCatalog, permissionCatalogLoaded } = useRolesStore(
    useShallow((s) => ({
      permissionCatalog: s.permissionCatalog,
      permissionCatalogLoaded: s.permissionCatalogLoaded,
    })),
  );

  const groups = useMemo(
    () => getPermissionGroupsByScope(permissionCatalog, "server"),
    [permissionCatalog],
  );

  const adminPermission = useMemo(
    () =>
      permissionCatalog.find(
        (permission) => permission.key === "ADMINISTRATOR",
      ),
    [permissionCatalog],
  );

  const adminPermissionBit = adminPermission
    ? getPermissionBit(adminPermission)
    : PERMISSIONS.ADMINISTRATOR;

  const handleToggle = useCallback(
    (bit: bigint) => {
      const isEnabled = hasPermission(permissions, bit);
      const newPermissions = setPermission(permissions, bit, !isEnabled);
      onChange(newPermissions);
    },
    [permissions, onChange],
  );

  // Check if ADMINISTRATOR is enabled (which enables all other permissions)
  const isAdmin = hasPermission(permissions, adminPermissionBit);

  if (!permissionCatalogLoaded) {
    return (
      <div className={styles.loadingState} aria-busy="true">
        Loading permissions...
      </div>
    );
  }

  return (
    <div className={styles.grid}>
      {groups.map((group) => (
        <div key={group.name} className={styles.group}>
          <h4 className={styles.groupTitle}>{group.name}</h4>
          <div className={styles.permissions}>
            {group.permissions.map((permission) => {
              const permValue = getPermissionBit(permission);
              const isEnabled = hasPermission(permissions, permValue);
              const isDisabled =
                readOnly ||
                (permission.key !== "ADMINISTRATOR" && isAdmin) ||
                (disabledPermissions & permValue) !== 0n;

              return (
                <label
                  key={`${permission.key}-${permission.bit}`}
                  className={`${styles.permission} ${isDisabled ? styles.disabled : ""}`}
                >
                  <input
                    type="checkbox"
                    checked={isEnabled}
                    onChange={() => handleToggle(permValue)}
                    disabled={isDisabled}
                    className={styles.checkbox}
                  />
                  <div className={styles.permissionInfo}>
                    <span className={styles.permissionLabel}>
                      {permission.label}
                    </span>
                    <span className={styles.permissionDescription}>
                      {permission.description}
                    </span>
                  </div>
                </label>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
