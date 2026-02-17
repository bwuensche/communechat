/**
 * Skeleton Component
 * Premium loading states with shimmer animation
 *
 * @example
 * // Basic usage
 * <Skeleton variant="avatar" size="md" />
 *
 * // Multiple items
 * <Skeleton variant="text" count={3} />
 *
 * // Compound skeletons
 * <Skeleton.UserRow />
 * <Skeleton.StatCard />
 * <Skeleton.TableRows count={5} columns={4} />
 */

import { forwardRef, memo } from "react";
import styles from "./Skeleton.module.css";

// ============================================================================
// Types
// ============================================================================

type SkeletonVariant =
  | "text"
  | "avatar"
  | "card"
  | "tableRow"
  | "button"
  | "badge";
type SkeletonSize = "xs" | "sm" | "md" | "lg" | "xl";
type SkeletonAnimation = "shimmer" | "pulse" | "none";

interface SkeletonProps {
  /** Shape variant of the skeleton */
  variant?: SkeletonVariant;
  /** Size - maps to design system sizes */
  size?: SkeletonSize;
  /** Width override (e.g., '100%', '200px') */
  width?: string | number;
  /** Height override */
  height?: string | number;
  /** Number of repeated items (for lists) */
  count?: number;
  /** Animation style */
  animation?: SkeletonAnimation;
  /** Additional class name */
  className?: string;
  /** Accessible label for screen readers */
  "aria-label"?: string;
}

// ============================================================================
// Helper Functions
// ============================================================================

function getVariantClass(variant: SkeletonVariant): string {
  return styles[variant] || "";
}

function getSizeClass(variant: SkeletonVariant, size: SkeletonSize): string {
  const sizeKey = `${variant}${size.charAt(0).toUpperCase()}${size.slice(1)}`;
  return styles[sizeKey] || "";
}

function formatDimension(
  value: string | number | undefined,
): string | undefined {
  if (value === undefined) return undefined;
  return typeof value === "number" ? `${value}px` : value;
}

// ============================================================================
// Main Skeleton Component
// ============================================================================

export const Skeleton = memo(
  forwardRef<HTMLDivElement, SkeletonProps>(
    (
      {
        variant = "text",
        size = "md",
        width,
        height,
        count = 1,
        animation = "shimmer",
        className = "",
        "aria-label": ariaLabel,
      },
      ref,
    ) => {
      const variantClass = getVariantClass(variant);
      const sizeClass = getSizeClass(variant, size);
      const animationClass = animation !== "shimmer" ? styles[animation] : "";

      const style = {
        ...(width && { width: formatDimension(width) }),
        ...(height && { height: formatDimension(height) }),
      };

      const items = Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          ref={i === 0 ? ref : undefined}
          className={`${styles.skeleton} ${variantClass} ${sizeClass} ${animationClass} ${className}`}
          style={style}
          role="status"
          aria-busy="true"
          aria-label={ariaLabel || `Loading ${variant}`}
        />
      ));

      return count === 1 ? items[0] : <>{items}</>;
    },
  ),
);

Skeleton.displayName = "Skeleton";

// ============================================================================
// Compound Components
// ============================================================================

interface UserRowSkeletonProps {
  className?: string;
}

export function SkeletonUserRow({ className = "" }: UserRowSkeletonProps) {
  return (
    <div
      className={`${styles.userRow} ${className}`}
      role="status"
      aria-busy="true"
      aria-label="Loading user"
    >
      <div className={`${styles.skeleton} ${styles.userRowAvatar}`} />
      <div className={styles.userRowText}>
        <div className={`${styles.skeleton} ${styles.userRowName}`} />
        <div className={`${styles.skeleton} ${styles.userRowMeta}`} />
      </div>
    </div>
  );
}

interface StatCardSkeletonProps {
  className?: string;
}

export function SkeletonStatCard({ className = "" }: StatCardSkeletonProps) {
  return (
    <div
      className={`${styles.statCard} ${className}`}
      role="status"
      aria-busy="true"
      aria-label="Loading stat card"
    >
      <div className={`${styles.skeleton} ${styles.statLabel}`} />
      <div className={`${styles.skeleton} ${styles.statValue}`} />
      <div className={`${styles.skeleton} ${styles.statChange}`} />
    </div>
  );
}

interface TableRowsSkeletonProps {
  count?: number;
  columns?: number;
  className?: string;
}

export function SkeletonTableRows({
  count = 5,
  columns = 4,
  className = "",
}: TableRowsSkeletonProps) {
  return (
    <div
      className={`${styles.tableContainer} ${className}`}
      role="status"
      aria-busy="true"
      aria-label="Loading table"
    >
      {/* Header */}
      <div
        className={styles.tableHeader}
        style={{ gridTemplateColumns: `repeat(${columns}, 1fr)` }}
      >
        {Array.from({ length: columns }, (_, i) => (
          <div
            key={`header-${i}`}
            className={`${styles.skeleton} ${styles.tableHeaderCell}`}
          />
        ))}
      </div>
      {/* Rows */}
      {Array.from({ length: count }, (_, rowIndex) => (
        <div
          key={`row-${rowIndex}`}
          className={styles.tableRow}
          style={{ gridTemplateColumns: `repeat(${columns}, 1fr)` }}
        >
          {Array.from({ length: columns }, (_, colIndex) => (
            <div
              key={`cell-${rowIndex}-${colIndex}`}
              className={`${styles.skeleton} ${styles.tableRowCell}`}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

// ============================================================================
// Hook for Smooth Transition
// ============================================================================

import { useState, useEffect } from "react";

export function useSkeletonTransition(isLoading: boolean) {
  const [showSkeleton, setShowSkeleton] = useState(isLoading);
  const [isTransitioning, setIsTransitioning] = useState(false);

  useEffect(() => {
    if (!isLoading && showSkeleton) {
      setIsTransitioning(true);
      const timer = setTimeout(() => {
        setShowSkeleton(false);
        setIsTransitioning(false);
      }, 200); // Match CSS duration
      return () => clearTimeout(timer);
    }
    if (isLoading) setShowSkeleton(true);
  }, [isLoading, showSkeleton]);

  return {
    showSkeleton,
    isTransitioning,
    skeletonClassName: isTransitioning ? styles.fadeOut : "",
    contentClassName: !showSkeleton && !isLoading ? styles.contentFadeIn : "",
  };
}

// ============================================================================
// Exports
// ============================================================================

export default Skeleton;
