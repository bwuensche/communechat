// Members tab for server settings (F005, F008)

import { useState, useEffect } from "react";
import { useShallow } from "zustand/react/shallow";
import {
  useRolesStore,
  type MemberWithUser,
  type SerializedRole,
} from "../../../stores/roles";
import { usePresenceStore } from "../../../stores/presence";
import { PresenceIndicator } from "../../profile";
import styles from "./MembersTab.module.css";

interface MembersTabProps {
  serverId: string;
}

export function MembersTab({ serverId }: MembersTabProps) {
  const {
    roles,
    members,
    fetchRoles,
    fetchMembers,
    updateMemberRoles,
    loading,
    error,
  } = useRolesStore(
    useShallow((s) => ({
      roles: s.roles,
      members: s.members,
      fetchRoles: s.fetchRoles,
      fetchMembers: s.fetchMembers,
      updateMemberRoles: s.updateMemberRoles,
      loading: s.loading,
      error: s.error,
    })),
  );

  const { userPresence, fetchUsersPresence, getUserPresence } =
    usePresenceStore(
      useShallow((s) => ({
        userPresence: s.userPresence,
        fetchUsersPresence: s.fetchUsersPresence,
        getUserPresence: s.getUserPresence,
      })),
    );

  const [selectedMember, setSelectedMember] = useState<MemberWithUser | null>(
    null,
  );
  const [selectedRoles, setSelectedRoles] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    fetchRoles(serverId);
    fetchMembers(serverId);
  }, [serverId, fetchRoles, fetchMembers]);

  // Fetch presence for visible members (F008)
  useEffect(() => {
    if (members.length > 0) {
      const userIds = members.map((m) => m.userId);
      fetchUsersPresence(userIds);
    }
  }, [members, fetchUsersPresence]);

  const handleSelectMember = (member: MemberWithUser) => {
    setSelectedMember(member);
    setSelectedRoles(member.roleIds);
  };

  const handleToggleRole = (roleId: string) => {
    setSelectedRoles((prev) =>
      prev.includes(roleId)
        ? prev.filter((id) => id !== roleId)
        : [...prev, roleId],
    );
  };

  const handleSaveRoles = async () => {
    if (!selectedMember) return;
    try {
      await updateMemberRoles(serverId, selectedMember.userId, selectedRoles);
      setSelectedMember(null);
    } catch (err) {
      // Error handled by store
    }
  };

  const handleCancelEdit = () => {
    setSelectedMember(null);
    setSelectedRoles([]);
  };

  // Filter members by search query
  const filteredMembers = members.filter((member) => {
    const query = searchQuery.toLowerCase();
    return (
      member.user.username.toLowerCase().includes(query) ||
      member.user.displayName.toLowerCase().includes(query) ||
      (member.nickname?.toLowerCase().includes(query) ?? false)
    );
  });

  // Get role by ID
  const getRoleById = (roleId: string): SerializedRole | undefined => {
    return roles.find((r) => r.id === roleId);
  };

  // Assignable roles (excluding @everyone)
  const assignableRoles = roles
    .filter((r) => !r.isDefault)
    .sort((a, b) => b.position - a.position);

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <h3 className={styles.title}>Members</h3>
        <span className={styles.memberCount}>{members.length} members</span>
      </div>

      <input
        type="text"
        placeholder="Search members..."
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        className={styles.searchInput}
      />

      {error && <p className={styles.error}>{error}</p>}

      <div className={styles.content}>
        <div className={styles.memberList}>
          {loading && members.length === 0 ? (
            <p className={styles.loading}>Loading members...</p>
          ) : filteredMembers.length === 0 ? (
            <p className={styles.empty}>No members found</p>
          ) : (
            filteredMembers.map((member) => (
              <div
                key={member.userId}
                className={`${styles.memberItem} ${
                  selectedMember?.userId === member.userId
                    ? styles.selected
                    : ""
                }`}
                onClick={() => handleSelectMember(member)}
              >
                <div className={styles.memberAvatarWrapper}>
                  <div className={styles.memberAvatar}>
                    {member.user.avatarUrl ? (
                      <img src={member.user.avatarUrl} alt="" />
                    ) : (
                      <span>
                        {member.user.displayName.charAt(0).toUpperCase()}
                      </span>
                    )}
                  </div>
                  <PresenceIndicator
                    status={getUserPresence(member.userId)?.status || "offline"}
                    size="sm"
                    className={styles.presenceIndicator}
                  />
                </div>
                <div className={styles.memberInfo}>
                  <span className={styles.memberName}>
                    {member.nickname || member.user.displayName}
                  </span>
                  <span className={styles.memberUsername}>
                    @{member.user.username}
                  </span>
                </div>
                <div className={styles.memberRoles}>
                  {member.roleIds.slice(0, 3).map((roleId) => {
                    const role = getRoleById(roleId);
                    if (!role) return null;
                    return (
                      <span
                        key={roleId}
                        className={styles.roleBadge}
                        style={{
                          backgroundColor:
                            role.color || "var(--color-text-secondary)",
                        }}
                        title={role.name}
                      />
                    );
                  })}
                  {member.roleIds.length > 3 && (
                    <span className={styles.moreRoles}>
                      +{member.roleIds.length - 3}
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {selectedMember && (
          <div className={styles.roleEditor}>
            <h4 className={styles.editorTitle}>
              Edit Roles for{" "}
              {selectedMember.nickname || selectedMember.user.displayName}
            </h4>
            <div className={styles.roleCheckboxes}>
              {assignableRoles.map((role) => (
                <label key={role.id} className={styles.roleCheckbox}>
                  <input
                    type="checkbox"
                    checked={selectedRoles.includes(role.id)}
                    onChange={() => handleToggleRole(role.id)}
                  />
                  <span
                    className={styles.roleIndicator}
                    style={{
                      backgroundColor:
                        role.color || "var(--color-text-secondary)",
                    }}
                  />
                  <span className={styles.roleLabel}>{role.name}</span>
                </label>
              ))}
            </div>
            <div className={styles.editorActions}>
              <button
                onClick={handleCancelEdit}
                className={styles.cancelButton}
              >
                Cancel
              </button>
              <button
                onClick={handleSaveRoles}
                disabled={loading}
                className={styles.saveButton}
              >
                {loading ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
