// ReactionTooltip component (F012 Enhancement)
// Shows user avatars and names when hovering over reactions

import { useState, useEffect, useRef, useCallback } from 'react';
import styles from './ReactionTooltip.module.css';

interface User {
  id: string;
  username: string;
  avatarUrl?: string;
}

interface ReactionTooltipProps {
  emoji: string;
  count: number;
  userIds: string[];
  hasReacted: boolean;
  /** Optional: Pre-fetched user data */
  users?: User[];
  /** Position relative to trigger */
  position?: 'top' | 'bottom';
  /** Callback to fetch user data if not provided */
  onFetchUsers?: (userIds: string[]) => Promise<User[]>;
}

export function ReactionTooltip({
  emoji,
  count,
  userIds,
  hasReacted,
  users: initialUsers,
  position = 'top',
  onFetchUsers,
}: ReactionTooltipProps) {
  const [users, setUsers] = useState<User[]>(initialUsers || []);
  const [isLoading, setIsLoading] = useState(!initialUsers);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const [adjustedPosition, setAdjustedPosition] = useState(position);

  // Fetch users if not provided
  useEffect(() => {
    if (initialUsers) {
      setUsers(initialUsers);
      setIsLoading(false);
      return;
    }

    if (onFetchUsers && userIds.length > 0) {
      setIsLoading(true);
      onFetchUsers(userIds)
        .then((fetchedUsers) => {
          setUsers(fetchedUsers);
        })
        .catch(() => {
          // On error, show placeholder
          setUsers(
            userIds.map((id) => ({
              id,
              username: 'User',
            }))
          );
        })
        .finally(() => {
          setIsLoading(false);
        });
    } else {
      setIsLoading(false);
    }
  }, [userIds, initialUsers, onFetchUsers]);

  // Adjust position if tooltip would overflow viewport
  useEffect(() => {
    if (tooltipRef.current) {
      const rect = tooltipRef.current.getBoundingClientRect();
      const viewportHeight = window.innerHeight;

      if (position === 'top' && rect.top < 8) {
        setAdjustedPosition('bottom');
      } else if (position === 'bottom' && rect.bottom > viewportHeight - 8) {
        setAdjustedPosition('top');
      } else {
        setAdjustedPosition(position);
      }
    }
  }, [position]);

  // Generate display text
  const getDisplayText = useCallback((): string => {
    if (isLoading) return 'Loading...';

    const displayUsers = users.slice(0, 5);
    const remaining = count - displayUsers.length;

    if (displayUsers.length === 0) {
      if (hasReacted) return 'You reacted';
      return `${count} reaction${count !== 1 ? 's' : ''}`;
    }

    const names = displayUsers.map((u) => u.username);

    if (hasReacted && !names.includes('You')) {
      names.unshift('You');
      if (names.length > 5) names.pop();
    }

    if (remaining > 0) {
      return `${names.join(', ')} and ${remaining} more`;
    }

    if (names.length === 1) return names[0] ?? '';
    if (names.length === 2) return names.join(' and ');
    return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1] ?? ''}`;
  }, [users, count, hasReacted, isLoading]);

  // Get initials for avatar fallback
  const getInitials = (username: string): string => {
    return username
      .split(' ')
      .map((n) => n[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);
  };

  return (
    <div
      ref={tooltipRef}
      className={`${styles.tooltip} ${styles[adjustedPosition]}`}
      role="tooltip"
    >
      <div className={styles.content}>
        {/* Emoji display */}
        <span className={styles.emoji}>{emoji}</span>

        {/* Avatars */}
        {!isLoading && users.length > 0 && (
          <div className={styles.avatars}>
            {users.slice(0, 5).map((user, index) => (
              <div
                key={user.id}
                className={styles.avatar}
                style={{ zIndex: 5 - index }}
                title={user.username}
              >
                {user.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt={user.username}
                    className={styles.avatarImage}
                  />
                ) : (
                  <span className={styles.avatarInitials}>
                    {getInitials(user.username)}
                  </span>
                )}
              </div>
            ))}
            {count > 5 && (
              <div className={styles.avatarMore}>+{count - 5}</div>
            )}
          </div>
        )}

        {/* Loading state */}
        {isLoading && (
          <div className={styles.loading}>
            <div className={styles.loadingDot} />
            <div className={styles.loadingDot} />
            <div className={styles.loadingDot} />
          </div>
        )}

        {/* Text */}
        <span className={styles.text}>{getDisplayText()}</span>
      </div>

      {/* Arrow */}
      <div className={styles.arrow} />
    </div>
  );
}
