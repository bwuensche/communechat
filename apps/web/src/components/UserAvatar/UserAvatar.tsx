/**
 * UserAvatar Component
 * Displays user avatar with image, fallback initials, and presence indicator
 *
 * @example
 * // Basic usage
 * <UserAvatar name="John Doe" userId="user-123" />
 *
 * // With presence
 * <UserAvatar name="John Doe" userId="user-123" src={avatarUrl} status="online" showPresence />
 *
 * // Interactive
 * <UserAvatar name="John Doe" userId="user-123" interactive onClick={handleClick} />
 */

import { useState, useMemo, forwardRef, memo } from "react";
import styles from "./UserAvatar.module.css";

// ============================================================================
// Types
// ============================================================================

type AvatarSize = "xs" | "sm" | "md" | "lg" | "xl";
type PresenceStatus = "online" | "idle" | "dnd" | "offline";

interface UserAvatarProps {
  /** User's avatar URL (optional - falls back to initials) */
  src?: string | null;
  /** User's display name or username for initials */
  name: string;
  /** User ID for consistent color generation */
  userId: string;
  /** Size variant */
  size?: AvatarSize;
  /** Online presence status */
  status?: PresenceStatus;
  /** Whether to show the presence indicator */
  showPresence?: boolean;
  /** Whether presence dot should pulse (for online status) */
  pulseOnline?: boolean;
  /** Enable hover scale effect */
  interactive?: boolean;
  /** Click handler */
  onClick?: () => void;
  /** Additional class name */
  className?: string;
  /** Accessible label override */
  alt?: string;
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Generates a consistent HSL color from a user ID
 * Uses hash function for deterministic colors
 */
function generateAvatarColor(userId: string): string {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) {
    hash = (hash << 5) - hash + userId.charCodeAt(i);
    hash |= 0; // Convert to 32-bit integer
  }
  // Generate hue (0-360), keep saturation and lightness fixed for readability
  const hue = Math.abs(hash) % 360;
  return `hsl(${hue}, 65%, 45%)`;
}

/**
 * Extracts initials from a name
 * - Single word: first character
 * - Multiple words: first and last initial
 */
function getInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "?";

  const parts = trimmed.split(/\s+/);
  const firstPart = parts[0] ?? "";
  const lastPart = parts[parts.length - 1] ?? "";
  if (parts.length === 1) {
    return firstPart.charAt(0).toUpperCase();
  }
  return (firstPart.charAt(0) + lastPart.charAt(0)).toUpperCase();
}

/**
 * Gets the presence dot size class based on avatar size
 */
function getPresenceDotSize(size: AvatarSize): string {
  switch (size) {
    case "xs":
    case "sm":
      return styles.presenceDotSm ?? "";
    case "md":
      return styles.presenceDotMd ?? "";
    case "lg":
    case "xl":
      return styles.presenceDotLg ?? "";
    default:
      return styles.presenceDotMd ?? "";
  }
}

// ============================================================================
// Component
// ============================================================================

export const UserAvatar = memo(
  forwardRef<HTMLDivElement, UserAvatarProps>(
    (
      {
        src,
        name,
        userId,
        size = "md",
        status,
        showPresence = true,
        pulseOnline = false,
        interactive = false,
        onClick,
        className = "",
        alt,
      },
      ref,
    ) => {
      const [imgError, setImgError] = useState(false);

      // Memoize computed values
      const backgroundColor = useMemo(
        () => generateAvatarColor(userId),
        [userId],
      );
      const initials = useMemo(() => getInitials(name), [name]);

      // Build class names
      const sizeClass = styles[size];
      const presencePositionClass =
        styles[`presence${size.charAt(0).toUpperCase()}${size.slice(1)}`];
      const presenceDotSizeClass = getPresenceDotSize(size);

      const showImage = src && !imgError;

      // Handle keyboard activation
      const handleKeyDown = (e: React.KeyboardEvent) => {
        if (interactive && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onClick?.();
        }
      };

      return (
        <div ref={ref} className={`${styles.wrapper} ${className}`}>
          <div
            className={`${styles.avatar} ${sizeClass} ${interactive ? styles.interactive : ""}`}
            style={!showImage ? { backgroundColor } : undefined}
            onClick={interactive ? onClick : undefined}
            onKeyDown={handleKeyDown}
            role={interactive ? "button" : "img"}
            tabIndex={interactive ? 0 : undefined}
            aria-label={alt || name}
          >
            {showImage ? (
              <img
                src={src}
                alt={alt || name}
                className={styles.image}
                onError={() => setImgError(true)}
                loading="lazy"
              />
            ) : (
              <span className={styles.initials}>{initials}</span>
            )}
          </div>

          {showPresence && status && (
            <div
              className={`${styles.presenceWrapper} ${presencePositionClass}`}
            >
              <span
                className={`
                  ${styles.presenceDot}
                  ${presenceDotSizeClass}
                  ${styles[status]}
                  ${status === "online" && pulseOnline ? styles.pulse : ""}
                `}
                role="status"
                aria-label={`Status: ${status}`}
              />
            </div>
          )}
        </div>
      );
    },
  ),
);

UserAvatar.displayName = "UserAvatar";

// ============================================================================
// Avatar Group Component
// ============================================================================

interface AvatarGroupProps {
  /** Array of users to display */
  users: Array<{
    id: string;
    name: string;
    avatarUrl?: string | null;
  }>;
  /** Maximum avatars to show before overflow count */
  max?: number;
  /** Size of avatars */
  size?: AvatarSize;
  /** Additional class name */
  className?: string;
}

export function UserAvatarGroup({
  users,
  max = 4,
  size = "sm",
  className = "",
}: AvatarGroupProps) {
  const visibleUsers = users.slice(0, max);
  const overflowCount = users.length - max;

  return (
    <div
      className={`${styles.avatarGroup} ${className}`}
      role="group"
      aria-label={`${users.length} users`}
    >
      {overflowCount > 0 && (
        <div className={`${styles.wrapper}`} title={`+${overflowCount} more`}>
          <div
            className={`${styles.avatar} ${styles[size]} ${styles.avatarGroupOverflow}`}
          >
            +{overflowCount}
          </div>
        </div>
      )}
      {visibleUsers.reverse().map((user) => (
        <UserAvatar
          key={user.id}
          userId={user.id}
          name={user.name}
          src={user.avatarUrl}
          size={size}
        />
      ))}
    </div>
  );
}

// ============================================================================
// Exports
// ============================================================================

export { generateAvatarColor, getInitials };
export default UserAvatar;
