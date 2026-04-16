// Channel permissions component for managing role overrides (F005)

import { useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import {
  useChannelStore,
  type ChannelOverride,
} from "../../../stores/channels";
import { useRolesStore } from "../../../stores/roles";
import { ChannelPermissionGrid } from "../ChannelPermissionGrid";
import styles from "./ChannelPermissions.module.css";

interface ChannelPermissionsProps {
  channelId: string;
  serverId: string;
}

export function ChannelPermissions({
  channelId,
  serverId,
}: ChannelPermissionsProps) {
  const [selectedRoleId, setSelectedRoleId] = useState<string | null>(null);
  const [localAllow, setLocalAllow] = useState(0n);
  const [localDeny, setLocalDeny] = useState(0n);
  const [saving, setSaving] = useState(false);

  const {
    fetchChannelOverrides,
    setChannelOverride,
    deleteChannelOverride,
    getOverridesForChannel,
    error: channelError,
  } = useChannelStore(
    useShallow((s) => ({
      fetchChannelOverrides: s.fetchChannelOverrides,
      setChannelOverride: s.setChannelOverride,
      deleteChannelOverride: s.deleteChannelOverride,
      getOverridesForChannel: s.getOverridesForChannel,
      error: s.error,
    })),
  );

  const {
    roles,
    fetchRoles,
    error: rolesError,
  } = useRolesStore(
    useShallow((s) => ({
      roles: s.roles,
      fetchRoles: s.fetchRoles,
      error: s.error,
    })),
  );

  const overrides = getOverridesForChannel(channelId);

  // Fetch data on mount
  useEffect(() => {
    fetchRoles(serverId);
    fetchChannelOverrides(channelId);
  }, [serverId, channelId, fetchRoles, fetchChannelOverrides]);

  // Update local state when role selection changes
  useEffect(() => {
    if (selectedRoleId) {
      const override = overrides.find((o) => o.roleId === selectedRoleId);
      if (override) {
        setLocalAllow(BigInt(override.allow));
        setLocalDeny(BigInt(override.deny));
      } else {
        setLocalAllow(0n);
        setLocalDeny(0n);
      }
    }
  }, [selectedRoleId, overrides]);

  const handleRoleSelect = (roleId: string) => {
    setSelectedRoleId(roleId);
  };

  const handlePermissionChange = (allow: bigint, deny: bigint) => {
    setLocalAllow(allow);
    setLocalDeny(deny);
  };

  const handleSave = async () => {
    if (!selectedRoleId) return;

    setSaving(true);
    try {
      // If both allow and deny are 0, delete the override
      if (localAllow === 0n && localDeny === 0n) {
        const existingOverride = overrides.find(
          (o) => o.roleId === selectedRoleId,
        );
        if (existingOverride) {
          await deleteChannelOverride(channelId, selectedRoleId);
        }
      } else {
        await setChannelOverride(
          channelId,
          selectedRoleId,
          localAllow.toString(),
          localDeny.toString(),
        );
      }
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    if (selectedRoleId) {
      const override = overrides.find((o) => o.roleId === selectedRoleId);
      if (override) {
        setLocalAllow(BigInt(override.allow));
        setLocalDeny(BigInt(override.deny));
      } else {
        setLocalAllow(0n);
        setLocalDeny(0n);
      }
    }
  };

  const selectedRole = roles.find((r) => r.id === selectedRoleId);
  const hasChanges = (() => {
    const override = overrides.find((o) => o.roleId === selectedRoleId);
    if (override) {
      return (
        localAllow.toString() !== override.allow ||
        localDeny.toString() !== override.deny
      );
    }
    return localAllow !== 0n || localDeny !== 0n;
  })();

  const error = channelError || rolesError;

  return (
    <div className={styles.container}>
      <div className={styles.rolesList}>
        <h3 className={styles.title}>Roles</h3>
        <p className={styles.description}>
          Select a role to configure channel-specific permissions.
        </p>
        <div className={styles.roles}>
          {roles.map((role) => {
            const hasOverride = overrides.some((o) => o.roleId === role.id);
            return (
              <button
                key={role.id}
                type="button"
                className={`${styles.roleItem} ${selectedRoleId === role.id ? styles.selected : ""} ${hasOverride ? styles.hasOverride : ""}`}
                onClick={() => handleRoleSelect(role.id)}
              >
                {role.color && (
                  <span
                    className={styles.roleColor}
                    style={{ backgroundColor: role.color }}
                  />
                )}
                <span className={styles.roleName}>{role.name}</span>
                {hasOverride && (
                  <span
                    className={styles.overrideIndicator}
                    aria-label="has custom permissions"
                  >
                    <span aria-hidden="true">*</span>
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className={styles.permissionsPanel}>
        {selectedRole ? (
          <>
            <div className={styles.panelHeader}>
              <h3 className={styles.title}>
                Permissions for{" "}
                <span style={{ color: selectedRole.color || undefined }}>
                  {selectedRole.name}
                </span>
              </h3>
              <p className={styles.description}>
                Override permissions for this role in this channel. Inherit
                means use the role&apos;s server-level permission.
              </p>
            </div>

            <div className={styles.gridContainer}>
              <ChannelPermissionGrid
                allow={localAllow}
                deny={localDeny}
                onChange={handlePermissionChange}
              />
            </div>

            {error && <p className={styles.error}>{error}</p>}

            <div className={styles.actions}>
              <button
                type="button"
                className={styles.resetButton}
                onClick={handleReset}
                disabled={!hasChanges || saving}
              >
                Reset
              </button>
              <button
                type="button"
                className={styles.saveButton}
                onClick={handleSave}
                disabled={!hasChanges || saving}
              >
                {saving ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </>
        ) : (
          <div className={styles.noSelection}>
            <p>
              Select a role from the list to configure its channel permissions.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
