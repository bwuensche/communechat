// Members Panel component (F008)
// Slide-out panel showing server members with presence status

import { useEffect, useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { useRolesStore, type MemberWithUser } from "../../../stores/roles";
import { usePresenceStore } from "../../../stores/presence";
import { PresenceIndicator } from "../../profile";
import type { PresenceStatus, PresenceData } from "@commune/types";
import styles from "./MembersPanel.module.css";

interface MembersPanelProps {
  serverId: string;
  onClose: () => void;
}

interface GroupedMembers {
  online: MemberWithUser[];
  idle: MemberWithUser[];
  dnd: MemberWithUser[];
  offline: MemberWithUser[];
}

export function MembersPanel({ serverId, onClose }: MembersPanelProps) {
  const { members, fetchMembers, loading } = useRolesStore(
    useShallow((s) => ({
      members: s.members,
      fetchMembers: s.fetchMembers,
      loading: s.loading,
    })),
  );
  const { userPresence, fetchUsersPresence } = usePresenceStore(
    useShallow((s) => ({
      userPresence: s.userPresence,
      fetchUsersPresence: s.fetchUsersPresence,
    })),
  );

  // Fetch members when panel opens
  useEffect(() => {
    fetchMembers(serverId);
  }, [serverId, fetchMembers]);

  // Fetch presence for all members once we have them
  useEffect(() => {
    if (members.length > 0) {
      const userIds = members.map((m) => m.userId);
      fetchUsersPresence(userIds);
    }
  }, [members, fetchUsersPresence]);

  // Group members by presence status
  const groupedMembers = useMemo((): GroupedMembers => {
    const groups: GroupedMembers = {
      online: [],
      idle: [],
      dnd: [],
      offline: [],
    };

    for (const member of members) {
      const presence = userPresence.get(member.userId);
      const status = presence?.status || "offline";

      switch (status) {
        case "online":
          groups.online.push(member);
          break;
        case "idle":
          groups.idle.push(member);
          break;
        case "dnd":
          groups.dnd.push(member);
          break;
        default:
          groups.offline.push(member);
      }
    }

    // Sort each group alphabetically by display name
    const sortByName = (a: MemberWithUser, b: MemberWithUser) => {
      const nameA = a.nickname || a.user.displayName || a.user.username;
      const nameB = b.nickname || b.user.displayName || b.user.username;
      return nameA.localeCompare(nameB);
    };

    groups.online.sort(sortByName);
    groups.idle.sort(sortByName);
    groups.dnd.sort(sortByName);
    groups.offline.sort(sortByName);

    return groups;
  }, [members, userPresence]);

  // Count online users (online + idle + dnd)
  const onlineCount =
    groupedMembers.online.length +
    groupedMembers.idle.length +
    groupedMembers.dnd.length;

  return (
    <aside className={styles.panel}>
      {/* Header */}
      <header className={styles.header}>
        <div className={styles.headerContent}>
          <h2 className={styles.title}>Members</h2>
          <span className={styles.count}>{onlineCount} online</span>
        </div>
        <button
          className={styles.closeButton}
          onClick={onClose}
          aria-label="Close members panel"
          type="button"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
            <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
          </svg>
        </button>
      </header>

      {/* Content */}
      <div className={styles.membersContainer}>
        {loading ? (
          <div className={styles.loadingState}>
            <div className={styles.spinner} />
            <p>Loading members...</p>
          </div>
        ) : members.length === 0 ? (
          <div className={styles.emptyState}>
            <svg
              width="48"
              height="48"
              viewBox="0 0 24 24"
              fill="currentColor"
              opacity="0.3"
            >
              <path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z" />
            </svg>
            <p className={styles.emptyText}>No members found</p>
          </div>
        ) : (
          <>
            {/* Online members */}
            {groupedMembers.online.length > 0 && (
              <MemberGroup
                title="Online"
                count={groupedMembers.online.length}
                members={groupedMembers.online}
                userPresence={userPresence}
              />
            )}

            {/* Idle members */}
            {groupedMembers.idle.length > 0 && (
              <MemberGroup
                title="Idle"
                count={groupedMembers.idle.length}
                members={groupedMembers.idle}
                userPresence={userPresence}
              />
            )}

            {/* Do Not Disturb members */}
            {groupedMembers.dnd.length > 0 && (
              <MemberGroup
                title="Do Not Disturb"
                count={groupedMembers.dnd.length}
                members={groupedMembers.dnd}
                userPresence={userPresence}
              />
            )}

            {/* Offline members */}
            {groupedMembers.offline.length > 0 && (
              <MemberGroup
                title="Offline"
                count={groupedMembers.offline.length}
                members={groupedMembers.offline}
                userPresence={userPresence}
              />
            )}
          </>
        )}
      </div>
    </aside>
  );
}

interface MemberGroupProps {
  title: string;
  count: number;
  members: MemberWithUser[];
  userPresence: Map<string, PresenceData>;
}

function MemberGroup({
  title,
  count,
  members,
  userPresence,
}: MemberGroupProps) {
  return (
    <div className={styles.group}>
      <h3 className={styles.groupTitle}>
        {title} — {count}
      </h3>
      <div className={styles.memberList}>
        {members.map((member) => (
          <MemberItem
            key={member.userId}
            member={member}
            presence={userPresence.get(member.userId)}
          />
        ))}
      </div>
    </div>
  );
}

interface MemberItemProps {
  member: MemberWithUser;
  presence?: PresenceData;
}

function MemberItem({ member, presence }: MemberItemProps) {
  const displayName =
    member.nickname || member.user.displayName || member.user.username;
  const status: PresenceStatus = presence?.status || "offline";

  return (
    <div className={styles.memberItem}>
      <div className={styles.avatarContainer}>
        {member.user.avatarUrl ? (
          <img
            src={member.user.avatarUrl}
            alt={displayName}
            className={styles.avatar}
          />
        ) : (
          <div className={styles.avatarPlaceholder}>
            {displayName[0]?.toUpperCase() || "?"}
          </div>
        )}
        <PresenceIndicator
          status={status}
          size="sm"
          showBorder
          className={styles.presenceIndicator}
          customStatus={presence?.customStatus}
          activity={presence?.activity}
        />
      </div>
      <div className={styles.memberInfo}>
        <span className={styles.memberName}>{displayName}</span>
        {presence?.activity?.details && (
          <span className={styles.activity}>{presence.activity.details}</span>
        )}
        {!presence?.activity?.details && presence?.customStatus && (
          <span className={styles.customStatus}>{presence.customStatus}</span>
        )}
      </div>
    </div>
  );
}
