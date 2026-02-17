// Tri-state permission grid for channel overrides (F005)
// Supports Inherit / Allow / Deny for each permission

import {
  PERMISSIONS,
  PERMISSION_METADATA,
  type PermissionKey,
} from "../../../stores/roles";
import styles from "./ChannelPermissionGrid.module.css";

type PermissionState = "inherit" | "allow" | "deny";

interface ChannelPermissionGridProps {
  allow: bigint;
  deny: bigint;
  onChange: (allow: bigint, deny: bigint) => void;
  readOnly?: boolean;
}

// Group permissions by category (same as PermissionGrid)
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
    ] as PermissionKey[],
  },
  {
    name: "Administration",
    permissions: [
      "ADMINISTRATOR",
      "BAN_MEMBERS",
      "KICK_MEMBERS",
    ] as PermissionKey[],
  },
];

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
  const handleStateChange = (
    permKey: PermissionKey,
    newState: PermissionState,
  ) => {
    const permValue = PERMISSIONS[permKey];
    const { allow: newAllow, deny: newDeny } = setPermissionState(
      allow,
      deny,
      permValue,
      newState,
    );
    onChange(newAllow, newDeny);
  };

  return (
    <div className={styles.grid}>
      {PERMISSION_GROUPS.map((group) => (
        <div key={group.name} className={styles.group}>
          <h4 className={styles.groupTitle}>{group.name}</h4>
          <div className={styles.permissions}>
            {group.permissions.map((permKey) => {
              const meta = PERMISSION_METADATA[permKey];
              const permValue = PERMISSIONS[permKey];
              const state = getPermissionState(allow, deny, permValue);

              return (
                <div
                  key={permKey}
                  className={`${styles.permission} ${readOnly ? styles.disabled : ""}`}
                >
                  <div className={styles.permissionInfo}>
                    <span className={styles.permissionLabel}>{meta.label}</span>
                    <span className={styles.permissionDescription}>
                      {meta.description}
                    </span>
                  </div>
                  <div className={styles.stateSelector}>
                    <button
                      type="button"
                      className={`${styles.stateButton} ${state === "inherit" ? styles.active : ""}`}
                      onClick={() => handleStateChange(permKey, "inherit")}
                      disabled={readOnly}
                      title="Inherit from role"
                    >
                      <span className={styles.stateIcon}>○</span>
                      <span className={styles.stateText}>Inherit</span>
                    </button>
                    <button
                      type="button"
                      className={`${styles.stateButton} ${styles.allowButton} ${state === "allow" ? styles.active : ""}`}
                      onClick={() => handleStateChange(permKey, "allow")}
                      disabled={readOnly}
                      title="Allow"
                    >
                      <span className={styles.stateIcon}>✓</span>
                      <span className={styles.stateText}>Allow</span>
                    </button>
                    <button
                      type="button"
                      className={`${styles.stateButton} ${styles.denyButton} ${state === "deny" ? styles.active : ""}`}
                      onClick={() => handleStateChange(permKey, "deny")}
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
