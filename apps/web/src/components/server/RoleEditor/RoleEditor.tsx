// Role editor modal component (F005)

import { useState, useEffect } from "react";
import { useShallow } from "zustand/react/shallow";
import {
  useRolesStore,
  parsePermissions,
  type SerializedRole,
} from "../../../stores/roles";
import { PermissionGrid } from "../PermissionGrid";
import styles from "./RoleEditor.module.css";

interface RoleEditorProps {
  isOpen: boolean;
  serverId: string;
  role?: SerializedRole;
  onClose: () => void;
  onSave: () => void;
}

// Predefined color palette
const COLOR_PALETTE = [
  "#FF6B6B",
  "#FF8E53",
  "#FFA94D",
  "#FFD93D",
  "#6BCB77",
  "#4ECDC4",
  "#45B7D1",
  "#5C7AEA",
  "#9B59B6",
  "#E056FD",
  "#FF7675",
  "#A29BFE",
  "#74B9FF",
  "#81ECEC",
  "#55EFC4",
  "#FFEAA7",
  "#DFE6E9",
  "#636E72",
];

export function RoleEditor({
  isOpen,
  serverId,
  role,
  onClose,
  onSave,
}: RoleEditorProps) {
  const { createRole, updateRole, deleteRole, loading, error, clearError } =
    useRolesStore(
      useShallow((s) => ({
        createRole: s.createRole,
        updateRole: s.updateRole,
        deleteRole: s.deleteRole,
        loading: s.loading,
        error: s.error,
        clearError: s.clearError,
      })),
    );

  const [name, setName] = useState("");
  const [color, setColor] = useState<string | null>(null);
  const [permissions, setPermissions] = useState(0n);
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const isEditing = !!role;
  const isDefaultRole = role?.isDefault ?? false;

  useEffect(() => {
    if (role) {
      setName(role.name);
      setColor(role.color);
      setPermissions(parsePermissions(role.permissions));
    } else {
      setName("");
      setColor(COLOR_PALETTE[0] ?? null);
      setPermissions(0n);
    }
    setShowDeleteConfirm(false);
  }, [role, isOpen]);

  if (!isOpen) return null;

  const handleSave = async () => {
    try {
      if (isEditing && role) {
        await updateRole(role.id, {
          name: name !== role.name ? name : undefined,
          color: color !== role.color ? color : undefined,
          permissions:
            permissions.toString() !== role.permissions
              ? permissions.toString()
              : undefined,
        });
      } else {
        await createRole(serverId, {
          name,
          color,
          permissions: permissions.toString(),
        });
      }
      onSave();
      handleClose();
    } catch (err) {
      // Error handled by store
    }
  };

  const handleDelete = async () => {
    if (!role) return;
    try {
      await deleteRole(role.id);
      onSave();
      handleClose();
    } catch (err) {
      // Error handled by store
    }
  };

  const handleClose = () => {
    clearError();
    setShowDeleteConfirm(false);
    onClose();
  };

  const hasChanges =
    isEditing && role
      ? name !== role.name ||
        color !== role.color ||
        permissions.toString() !== role.permissions
      : name.trim().length > 0;

  return (
    <div className={styles.overlay} onClick={handleClose}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <h2 className={styles.title}>
          {isEditing ? "Edit Role" : "Create Role"}
        </h2>

        {showDeleteConfirm ? (
          <div className={styles.confirmSection}>
            <p className={styles.confirmText}>
              Are you sure you want to delete the role{" "}
              <strong>{role?.name}</strong>? All members with this role will
              lose its permissions.
            </p>
            <div className={styles.confirmActions}>
              <button
                onClick={() => setShowDeleteConfirm(false)}
                className={styles.cancelButton}
              >
                Cancel
              </button>
              <button
                onClick={handleDelete}
                disabled={loading}
                className={styles.deleteConfirmButton}
              >
                {loading ? "Deleting..." : "Delete Role"}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className={styles.form}>
              <label className={styles.label}>
                <span className={styles.labelText}>Role Name</span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={64}
                  disabled={isDefaultRole}
                  placeholder="Enter role name"
                  className={styles.input}
                />
                {isDefaultRole && (
                  <span className={styles.hint}>
                    The @everyone role name cannot be changed
                  </span>
                )}
              </label>

              <div className={styles.colorSection}>
                <span className={styles.labelText}>Role Color</span>
                <div className={styles.colorPicker}>
                  <button
                    type="button"
                    className={styles.colorPreview}
                    style={{
                      backgroundColor: color || "var(--color-text-secondary)",
                    }}
                    onClick={() => setShowColorPicker(!showColorPicker)}
                  />
                  {showColorPicker && (
                    <div className={styles.colorPalette}>
                      <button
                        type="button"
                        className={`${styles.colorOption} ${!color ? styles.selected : ""}`}
                        style={{
                          backgroundColor: "var(--color-text-secondary)",
                        }}
                        onClick={() => {
                          setColor(null);
                          setShowColorPicker(false);
                        }}
                        title="No color"
                      />
                      {COLOR_PALETTE.map((c) => (
                        <button
                          key={c}
                          type="button"
                          className={`${styles.colorOption} ${color === c ? styles.selected : ""}`}
                          style={{ backgroundColor: c }}
                          onClick={() => {
                            setColor(c);
                            setShowColorPicker(false);
                          }}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className={styles.permissionsSection}>
                <span className={styles.labelText}>Permissions</span>
                <div className={styles.permissionsGrid}>
                  <PermissionGrid
                    permissions={permissions}
                    onChange={setPermissions}
                    readOnly={false}
                  />
                </div>
              </div>
            </div>

            {error && <p className={styles.error}>{error}</p>}

            {isEditing && !isDefaultRole && (
              <div className={styles.dangerZone}>
                <button
                  onClick={() => setShowDeleteConfirm(true)}
                  className={styles.deleteButton}
                >
                  Delete Role
                </button>
              </div>
            )}

            <div className={styles.actions}>
              <button onClick={handleClose} className={styles.cancelButton}>
                Cancel
              </button>
              <button
                onClick={handleSave}
                disabled={loading || !hasChanges || !name.trim()}
                className={styles.saveButton}
              >
                {loading
                  ? "Saving..."
                  : isEditing
                    ? "Save Changes"
                    : "Create Role"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
