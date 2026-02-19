// Tri-state permission grid for channel overrides (F005)
// Supports Inherit / Allow / Deny for each permission

import { useMemo } from "react";
import {
  getPermissionBit,
  getPermissionGroupsByScope,
  useRolesStore,
} from "../../../stores/roles";
import styles from "./ChannelPermissionGrid.module.css";

type PermissionState = "inherit" | "allow" | "deny";

interface ChannelPermissionGridProps {
  allow: bigint;
  deny: bigint;
  onChange: (allow: bigint, deny: bigint) => void;
  readOnly?: boolean;
}

function getPermissionState(
  allow: bigint,
  deny: bigint,
  permValue: bigint,
): PermissionState {
  if ((allow & permValue) !== 0n) return "allow";
  if ((deny & permValue) !== 0n) return "deny";
  return "inherit";
}

function setPermissionState(
  allow: bigint,
  deny: bigint,
  permValue: bigint,
  state: PermissionState,
): { allow: bigint; deny: bigint } {
  // Remove from both first
  let newAllow = allow & ~permValue;
  let newDeny = deny & ~permValue;

  // Then set the appropriate one
  if (state === "allow") {
    newAllow = newAllow | permValue;
  } else if (state === "deny") {
    newDeny = newDeny | permValue;
  }

  return { allow: newAllow, deny: newDeny };
}

export function ChannelPermissionGrid({
  allow,
  deny,
  onChange,
  readOnly = false,
}: ChannelPermissionGridProps) {
  const { permissionCatalog } = useRolesStore();

  const groups = useMemo(
    () => getPermissionGroupsByScope(permissionCatalog, "channel"),
    [permissionCatalog],
  );

  const handleStateChange = (bit: bigint, newState: PermissionState) => {
    const { allow: newAllow, deny: newDeny } = setPermissionState(
      allow,
      deny,
      bit,
      newState,
    );
    onChange(newAllow, newDeny);
  };

  return (
    <div className={styles.grid}>
      {groups.map((group) => (
        <div key={group.name} className={styles.group}>
          <h4 className={styles.groupTitle}>{group.name}</h4>
          <div className={styles.permissions}>
            {group.permissions.map((permission) => {
              const bit = getPermissionBit(permission);
              const state = getPermissionState(allow, deny, bit);

              return (
                <div
                  key={`${permission.key}-${permission.bit}`}
                  className={`${styles.permission} ${readOnly ? styles.disabled : ""}`}
                >
                  <div className={styles.permissionInfo}>
                    <span className={styles.permissionLabel}>
                      {permission.label}
                    </span>
                    <span className={styles.permissionDescription}>
                      {permission.description}
                    </span>
                  </div>
                  <div className={styles.stateSelector}>
                    <button
                      type="button"
                      className={`${styles.stateButton} ${state === "inherit" ? styles.active : ""}`}
                      onClick={() => handleStateChange(bit, "inherit")}
                      disabled={readOnly}
                      title="Inherit from role"
                    >
                      <span className={styles.stateIcon}>○</span>
                      <span className={styles.stateText}>Inherit</span>
                    </button>
                    <button
                      type="button"
                      className={`${styles.stateButton} ${styles.allowButton} ${state === "allow" ? styles.active : ""}`}
                      onClick={() => handleStateChange(bit, "allow")}
                      disabled={readOnly}
                      title="Allow"
                    >
                      <span className={styles.stateIcon}>✓</span>
                      <span className={styles.stateText}>Allow</span>
                    </button>
                    <button
                      type="button"
                      className={`${styles.stateButton} ${styles.denyButton} ${state === "deny" ? styles.active : ""}`}
                      onClick={() => handleStateChange(bit, "deny")}
                      disabled={readOnly}
                      title="Deny"
                    >
                      <span className={styles.stateIcon}>✕</span>
                      <span className={styles.stateText}>Deny</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
