// Permission grid component for role editing (F005)

import { useMemo } from "react";
import {
  PERMISSIONS,
  PERMISSION_METADATA,
  hasPermission,
  setPermission,
  type PermissionKey,
} from "../../../stores/roles";
import styles from "./PermissionGrid.module.css";

interface PermissionGridProps {
  permissions: bigint;
  onChange: (permissions: bigint) => void;
  disabledPermissions?: bigint;
  readOnly?: boolean;
}

// Group permissions by category
const PERMISSION_GROUPS = [
  {
    name: "General",
    permissions: [
      "VIEW_CHANNELS",
      "MANAGE_CHANNELS",
      "MANAGE_ROLES",
      "MANAGE_SERVER",
    ] as PermissionKey[],
  },
  {
    name: "Text Channels",
    permissions: [
      "SEND_MESSAGES",
      "MANAGE_MESSAGES",
      "EMBED_LINKS",
      "ATTACH_FILES",
      "MENTION_EVERYONE",
      "ADD_REACTIONS",
    ] as PermissionKey[],
  },
  {
    name: "Voice Channels",
    permissions: [
      "CONNECT",
      "SPEAK",
      "MUTE_MEMBERS",
      "DEAFEN_MEMBERS",
      "MOVE_MEMBERS",
      "USE_SOUNDBOARD",
      "MANAGE_SOUNDBOARD",
    ] as PermissionKey[],
  },
  {
    name: "Administration",
    permissions: [
      "ADMINISTRATOR",
      "BAN_MEMBERS",
      "KICK_MEMBERS",
      "VIEW_AUDIT_LOG",
    ] as PermissionKey[],
  },
  {
    name: "Fun",
    permissions: ["USE_VISUAL_EFFECTS"] as PermissionKey[],
  },
];

export function PermissionGrid({
  permissions,
  onChange,
  disabledPermissions = 0n,
  readOnly = false,
}: PermissionGridProps) {
  const handleToggle = (permKey: PermissionKey) => {
    const permValue = PERMISSIONS[permKey];
    const isEnabled = hasPermission(permissions, permValue);
    const newPermissions = setPermission(permissions, permValue, !isEnabled);
    onChange(newPermissions);
  };

  // Check if ADMINISTRATOR is enabled (which enables all other permissions)
  const isAdmin = hasPermission(permissions, PERMISSIONS.ADMINISTRATOR);

  return (
    <div className={styles.grid}>
      {PERMISSION_GROUPS.map((group) => (
        <div key={group.name} className={styles.group}>
          <h4 className={styles.groupTitle}>{group.name}</h4>
          <div className={styles.permissions}>
            {group.permissions.map((permKey) => {
              const meta = PERMISSION_METADATA[permKey];
              const permValue = PERMISSIONS[permKey];
              const isEnabled = hasPermission(permissions, permValue);
              const isDisabled =
                readOnly ||
                (permKey !== "ADMINISTRATOR" && isAdmin) ||
                (disabledPermissions & permValue) !== 0n;

              return (
                <label
                  key={permKey}
                  className={`${styles.permission} ${isDisabled ? styles.disabled : ""}`}
                >
                  <input
                    type="checkbox"
                    checked={isEnabled}
                    onChange={() => handleToggle(permKey)}
                    disabled={isDisabled}
                    className={styles.checkbox}
                  />
                  <div className={styles.permissionInfo}>
                    <span className={styles.permissionLabel}>{meta.label}</span>
                    <span className={styles.permissionDescription}>
                      {meta.description}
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
