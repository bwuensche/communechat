// Roles tab for server settings (F005)

import { useState, useEffect } from "react";
import { useShallow } from "zustand/react/shallow";
import { useRolesStore, type SerializedRole } from "../../../stores/roles";
import { RoleEditor } from "../RoleEditor";
import styles from "./RolesTab.module.css";

interface RolesTabProps {
  serverId: string;
}

export function RolesTab({ serverId }: RolesTabProps) {
  const { roles, fetchRoles, reorderRoles, loading, error } = useRolesStore(
    useShallow((s) => ({
      roles: s.roles,
      fetchRoles: s.fetchRoles,
      reorderRoles: s.reorderRoles,
      loading: s.loading,
      error: s.error,
    })),
  );
  const [editingRole, setEditingRole] = useState<SerializedRole | undefined>(
    undefined,
  );
  const [showRoleEditor, setShowRoleEditor] = useState(false);
  const [draggedId, setDraggedId] = useState<string | null>(null);

  useEffect(() => {
    fetchRoles(serverId);
  }, [serverId, fetchRoles]);

  const handleCreateRole = () => {
    setEditingRole(undefined);
    setShowRoleEditor(true);
  };

  const handleEditRole = (role: SerializedRole) => {
    setEditingRole(role);
    setShowRoleEditor(true);
  };

  const handleCloseEditor = () => {
    setShowRoleEditor(false);
    setEditingRole(undefined);
  };

  const handleSaveComplete = () => {
    fetchRoles(serverId);
  };

  const handleDragStart = (e: React.DragEvent, roleId: string) => {
    const role = roles.find((r) => r.id === roleId);
    if (role?.isDefault) {
      e.preventDefault();
      return;
    }
    setDraggedId(roleId);
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  };

  const handleDrop = async (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    if (!draggedId || draggedId === targetId) {
      setDraggedId(null);
      return;
    }

    const targetRole = roles.find((r) => r.id === targetId);
    if (targetRole?.isDefault) {
      setDraggedId(null);
      return;
    }

    const draggedIndex = roles.findIndex((r) => r.id === draggedId);
    const targetIndex = roles.findIndex((r) => r.id === targetId);

    if (draggedIndex === -1 || targetIndex === -1) {
      setDraggedId(null);
      return;
    }

    // Calculate new positions
    const newRoles = [...roles];
    const [draggedRole] = newRoles.splice(draggedIndex, 1);
    if (!draggedRole) return;
    newRoles.splice(targetIndex, 0, draggedRole);

    // Assign new positions (excluding @everyone which stays at 0)
    const positions = newRoles
      .filter((r) => !r.isDefault)
      .map((r, index) => ({
        id: r.id,
        position: newRoles.length - index, // Higher index = lower position
      }));

    try {
      await reorderRoles(serverId, positions);
    } catch (err) {
      // Error handled by store
    }

    setDraggedId(null);
  };

  const handleDragEnd = () => {
    setDraggedId(null);
  };

  // Sort roles by position (highest first), @everyone always at bottom
  const sortedRoles = [...roles].sort((a, b) => {
    if (a.isDefault) return 1;
    if (b.isDefault) return -1;
    return b.position - a.position;
  });

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <h3 className={styles.title}>Roles</h3>
        <button onClick={handleCreateRole} className={styles.createButton}>
          Create Role
        </button>
      </div>

      {error && <p className={styles.error}>{error}</p>}

      {loading && roles.length === 0 ? (
        <p className={styles.loading}>Loading roles...</p>
      ) : (
        <div className={styles.roleList}>
          {sortedRoles.map((role) => (
            <div
              key={role.id}
              className={`${styles.roleItem} ${draggedId === role.id ? styles.dragging : ""} ${role.isDefault ? styles.defaultRole : ""}`}
              draggable={!role.isDefault}
              onDragStart={(e) => handleDragStart(e, role.id)}
              onDragOver={handleDragOver}
              onDrop={(e) => handleDrop(e, role.id)}
              onDragEnd={handleDragEnd}
              onClick={() => handleEditRole(role)}
            >
              <div className={styles.roleInfo}>
                {!role.isDefault && (
                  <span className={styles.dragHandle} title="Drag to reorder">
                    &#x2630;
                  </span>
                )}
                <span
                  className={styles.roleColor}
                  style={{
                    backgroundColor:
                      role.color || "var(--color-text-secondary)",
                  }}
                />
                <span className={styles.roleName}>
                  {role.name}
                  {role.isDefault && (
                    <span className={styles.defaultBadge}>Default</span>
                  )}
                </span>
              </div>
              <span className={styles.editHint}>Click to edit</span>
            </div>
          ))}
        </div>
      )}

      <RoleEditor
        isOpen={showRoleEditor}
        serverId={serverId}
        role={editingRole}
        onClose={handleCloseEditor}
        onSave={handleSaveComplete}
      />
    </div>
  );
}
