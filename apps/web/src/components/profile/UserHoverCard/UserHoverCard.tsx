/**
 * User Hover Card Component
 * Floating preview card showing user details on hover
 *
 * @example
 * <UserHoverCard user={user}>
 *   <span>Username</span>
 * </UserHoverCard>
 */

import {
  useState,
  useRef,
  useCallback,
  useEffect,
  memo,
  ReactNode,
} from "react";
import { createPortal } from "react-dom";
import type { PresenceActivity } from "@commune/types";
import { UserAvatar } from "../UserAvatar";
import { formatPresenceStatus, formatLastSeen } from "../../../stores/presence";
import styles from "./UserHoverCard.module.css";

// ============================================================================
// Types
// ============================================================================

export interface UserHoverCardUser {
  id: string;
  username: string;
  displayName?: string;
  avatarUrl?: string | null;
  status?: "online" | "idle" | "dnd" | "offline";
  customStatus?: string | null;
  activity?: PresenceActivity | null;
  lastSeen?: number;
  bio?: string;
  joinedAt?: string | Date;
  stats?: {
    messages?: number;
    servers?: number;
    reactions?: number;
  };
  roles?: string[];
}

interface UserHoverCardProps {
  /** User data to display */
  user: UserHoverCardUser;
  /** Trigger element */
  children: ReactNode;
  /** Delay before showing card (ms) */
  delay?: number;
  /** Whether the card is disabled */
  disabled?: boolean;
  /** Quick actions to show */
  actions?: UserHoverCardAction[];
  /** Callback when card opens */
  onOpen?: () => void;
  /** Callback when card closes */
  onClose?: () => void;
}

export interface UserHoverCardAction {
  key: string;
  label: string;
  icon?: ReactNode;
  onClick: () => void;
  variant?: "default" | "primary" | "danger";
}

interface Position {
  top: number;
  left: number;
  placement: "top" | "bottom";
}

// ============================================================================
// Icons
// ============================================================================

function MessageIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </svg>
  );
}

function ServerIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <rect x="2" y="2" width="20" height="8" rx="2" ry="2" />
      <rect x="2" y="14" width="20" height="8" rx="2" ry="2" />
      <line x1="6" y1="6" x2="6.01" y2="6" />
      <line x1="6" y1="18" x2="6.01" y2="18" />
    </svg>
  );
}

function HeartIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
    </svg>
  );
}

function CalendarIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
      <line x1="16" y1="2" x2="16" y2="6" />
      <line x1="8" y1="2" x2="8" y2="6" />
      <line x1="3" y1="10" x2="21" y2="10" />
    </svg>
  );
}

// ============================================================================
// Helper Functions
// ============================================================================

function formatNumber(num: number): string {
  if (num >= 1000000) {
    return (num / 1000000).toFixed(1) + "M";
  }
  if (num >= 1000) {
    return (num / 1000).toFixed(1) + "K";
  }
  return num.toString();
}

function formatJoinDate(date: string | Date): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function calculatePosition(
  triggerRect: DOMRect,
  cardWidth: number,
  cardHeight: number,
): Position {
  const padding = 8;
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;

  // Determine vertical placement
  const spaceAbove = triggerRect.top;
  const spaceBelow = viewportHeight - triggerRect.bottom;
  const placement: "top" | "bottom" =
    spaceBelow >= cardHeight + padding || spaceBelow > spaceAbove
      ? "bottom"
      : "top";

  // Calculate vertical position
  let top: number;
  if (placement === "bottom") {
    top = triggerRect.bottom + padding;
  } else {
    top = triggerRect.top - cardHeight - padding;
  }

  // Calculate horizontal position (centered, with edge detection)
  let left = triggerRect.left + triggerRect.width / 2 - cardWidth / 2;

  // Keep within viewport bounds
  if (left < padding) {
    left = padding;
  } else if (left + cardWidth > viewportWidth - padding) {
    left = viewportWidth - cardWidth - padding;
  }

  // Clamp vertical position
  top = Math.max(padding, Math.min(top, viewportHeight - cardHeight - padding));

  return { top, left, placement };
}

// ============================================================================
// Component
// ============================================================================

export const UserHoverCard = memo(function UserHoverCard({
  user,
  children,
  delay = 300,
  disabled = false,
  actions = [],
  onOpen,
  onClose,
}: UserHoverCardProps) {
  const [isVisible, setIsVisible] = useState(false);
  const [position, setPosition] = useState<Position | null>(null);
  const triggerRef = useRef<HTMLSpanElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isHoveringCard = useRef(false);

  const showCard = useCallback(() => {
    if (disabled || !triggerRef.current) return;

    const triggerRect = triggerRef.current.getBoundingClientRect();
    // Estimate card size (will be adjusted after render)
    const estimatedWidth = 320;
    const estimatedHeight = 280;

    const pos = calculatePosition(triggerRect, estimatedWidth, estimatedHeight);
    setPosition(pos);
    setIsVisible(true);
    onOpen?.();
  }, [disabled, onOpen]);

  const hideCard = useCallback(() => {
    // Small delay to allow moving to the card
    timeoutRef.current = setTimeout(() => {
      if (!isHoveringCard.current) {
        setIsVisible(false);
        setPosition(null);
        onClose?.();
      }
    }, 100);
  }, [onClose]);

  const handleTriggerEnter = useCallback(() => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
    }
    timeoutRef.current = setTimeout(showCard, delay);
  }, [delay, showCard]);

  const handleTriggerLeave = useCallback(() => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
    }
    hideCard();
  }, [hideCard]);

  const handleCardEnter = useCallback(() => {
    isHoveringCard.current = true;
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
    }
  }, []);

  const handleCardLeave = useCallback(() => {
    isHoveringCard.current = false;
    hideCard();
  }, [hideCard]);

  // Click outside to close
  useEffect(() => {
    if (!isVisible) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (
        cardRef.current &&
        !cardRef.current.contains(e.target as Node) &&
        triggerRef.current &&
        !triggerRef.current.contains(e.target as Node)
      ) {
        setIsVisible(false);
        setPosition(null);
        onClose?.();
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isVisible, onClose]);

  // Escape to close
  useEffect(() => {
    if (!isVisible) return;

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsVisible(false);
        setPosition(null);
        onClose?.();
      }
    };

    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [isVisible, onClose]);

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  // Recalculate position after card renders
  useEffect(() => {
    if (isVisible && cardRef.current && triggerRef.current) {
      const triggerRect = triggerRef.current.getBoundingClientRect();
      const cardRect = cardRef.current.getBoundingClientRect();
      const newPos = calculatePosition(
        triggerRect,
        cardRect.width,
        cardRect.height,
      );
      setPosition(newPos);
    }
  }, [isVisible]);

  const displayName = user.displayName || user.username;
  const hasStats =
    user.stats &&
    (user.stats.messages || user.stats.servers || user.stats.reactions);

  // Build presence info text
  const presenceInfo = (() => {
    const parts: string[] = [];

    if (user.status) {
      parts.push(formatPresenceStatus(user.status));
    }

    if (user.activity?.details) {
      parts.push(user.activity.details);
    }

    if (user.status === "offline" && user.lastSeen) {
      parts.push(`Last seen ${formatLastSeen(user.lastSeen)}`);
    }

    return parts.length > 0 ? parts.join(" · ") : null;
  })();

  return (
    <>
      <span
        ref={triggerRef}
        className={styles.trigger}
        onMouseEnter={handleTriggerEnter}
        onMouseLeave={handleTriggerLeave}
      >
        {children}
      </span>

      {isVisible &&
        position &&
        createPortal(
          <div
            ref={cardRef}
            className={`${styles.card} ${styles[position.placement]}`}
            style={{ top: position.top, left: position.left }}
            onMouseEnter={handleCardEnter}
            onMouseLeave={handleCardLeave}
            role="tooltip"
          >
            {/* Header with avatar and name */}
            <div className={styles.header}>
              <UserAvatar
                userId={user.id}
                name={user.username}
                src={user.avatarUrl}
                size="lg"
                status={user.status}
                showPresence={true}
              />
              <div className={styles.headerInfo}>
                <div className={styles.displayName}>{displayName}</div>
                <div className={styles.username}>@{user.username}</div>
                {presenceInfo && (
                  <div className={styles.presenceInfo}>{presenceInfo}</div>
                )}
              </div>
            </div>

            {/* Custom status */}
            {user.customStatus && (
              <div className={styles.customStatus}>{user.customStatus}</div>
            )}

            {/* Bio */}
            {user.bio && <p className={styles.bio}>{user.bio}</p>}

            {/* Stats */}
            {hasStats && (
              <div className={styles.stats}>
                {user.stats?.messages !== undefined && (
                  <div className={styles.stat}>
                    <span className={styles.statIcon}>
                      <MessageIcon />
                    </span>
                    <span className={styles.statValue}>
                      {formatNumber(user.stats.messages)}
                    </span>
                    <span className={styles.statLabel}>messages</span>
                  </div>
                )}
                {user.stats?.servers !== undefined && (
                  <div className={styles.stat}>
                    <span className={styles.statIcon}>
                      <ServerIcon />
                    </span>
                    <span className={styles.statValue}>
                      {formatNumber(user.stats.servers)}
                    </span>
                    <span className={styles.statLabel}>servers</span>
                  </div>
                )}
                {user.stats?.reactions !== undefined && (
                  <div className={styles.stat}>
                    <span className={styles.statIcon}>
                      <HeartIcon />
                    </span>
                    <span className={styles.statValue}>
                      {formatNumber(user.stats.reactions)}
                    </span>
                    <span className={styles.statLabel}>reactions</span>
                  </div>
                )}
              </div>
            )}

            {/* Roles */}
            {user.roles && user.roles.length > 0 && (
              <div className={styles.roles}>
                {user.roles.slice(0, 3).map((role) => (
                  <span key={role} className={styles.role}>
                    {role}
                  </span>
                ))}
                {user.roles.length > 3 && (
                  <span className={styles.roleMore}>
                    +{user.roles.length - 3}
                  </span>
                )}
              </div>
            )}

            {/* Join date */}
            {user.joinedAt && (
              <div className={styles.joined}>
                <CalendarIcon />
                <span>Joined {formatJoinDate(user.joinedAt)}</span>
              </div>
            )}

            {/* Actions */}
            {actions.length > 0 && (
              <div className={styles.actions}>
                {actions.map((action) => (
                  <button
                    key={action.key}
                    className={`${styles.action} ${action.variant ? styles[action.variant] : ""}`}
                    onClick={action.onClick}
                    type="button"
                  >
                    {action.icon && (
                      <span className={styles.actionIcon}>{action.icon}</span>
                    )}
                    {action.label}
                  </button>
                ))}
              </div>
            )}
          </div>,
          document.body,
        )}
    </>
  );
});

export default UserHoverCard;
