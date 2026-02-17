/**
 * Filter Pills Component
 * Displays active filters as removable pill badges
 *
 * @example
 * <FilterPills
 *   filters={filterDefinitions}
 *   values={activeValues}
 *   onRemove={(key) => removeFilter(key)}
 * />
 */

import { memo, useMemo } from "react";
import type { FilterDefinition, FilterValues, DateRange } from "./FilterPanel";
import styles from "./FilterPanel.module.css";

// ============================================================================
// Types
// ============================================================================

interface FilterPillsProps {
  /** Filter definitions */
  filters: FilterDefinition[];
  /** Current filter values */
  values: FilterValues;
  /** Remove filter handler */
  onRemove: (key: string) => void;
  /** Compact mode (collapsed panel) */
  compact?: boolean;
}

interface ActivePill {
  key: string;
  label: string;
  displayValue: string;
}

// ============================================================================
// Helper Functions
// ============================================================================

function formatDateRange(range: DateRange): string {
  const parts: string[] = [];
  if (range.start) {
    parts.push(
      new Date(range.start).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      }),
    );
  }
  if (range.end) {
    const endDate = new Date(range.end).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    });
    if (range.start) {
      parts.push("–", endDate);
    } else {
      parts.push("Until", endDate);
    }
  } else if (range.start) {
    parts.push("+");
  }
  return parts.join(" ");
}

// ============================================================================
// Component
// ============================================================================

export const FilterPills = memo(function FilterPills({
  filters,
  values,
  onRemove,
  compact = false,
}: FilterPillsProps) {
  const activePills: ActivePill[] = useMemo(() => {
    const pills: ActivePill[] = [];

    Object.entries(values).forEach(([key, value]) => {
      if (value === undefined || value === "" || value === false) return;

      const filter = filters.find((f) => f.key === key);
      if (!filter) return;

      let displayValue: string;

      switch (filter.type) {
        case "select": {
          const option = filter.options?.find((o) => o.value === value);
          displayValue = option?.label || String(value);
          break;
        }
        case "multi-select": {
          const selectedValues = value as string[];
          if (selectedValues.length === 0) return;
          const labels = selectedValues
            .map((v) => filter.options?.find((o) => o.value === v)?.label || v)
            .slice(0, 2);
          displayValue = labels.join(", ");
          if (selectedValues.length > 2) {
            displayValue += ` +${selectedValues.length - 2}`;
          }
          break;
        }
        case "date-range": {
          const range = value as DateRange;
          if (!range.start && !range.end) return;
          displayValue = formatDateRange(range);
          break;
        }
        case "boolean": {
          displayValue = "Yes";
          break;
        }
        case "search": {
          displayValue = `"${String(value)}"`;
          break;
        }
        default:
          displayValue = String(value);
      }

      pills.push({
        key,
        label: filter.label,
        displayValue,
      });
    });

    return pills;
  }, [filters, values]);

  if (activePills.length === 0) return null;

  return (
    <div className={`${styles.pills} ${compact ? styles.pillsCompact : ""}`}>
      {activePills.map((pill, index) => (
        <span
          key={pill.key}
          className={styles.pill}
          style={{ animationDelay: `${index * 50}ms` }}
        >
          {!compact && <span className={styles.pillLabel}>{pill.label}:</span>}
          <span className={styles.pillValue}>{pill.displayValue}</span>
          <button
            className={styles.pillRemove}
            onClick={() => onRemove(pill.key)}
            type="button"
            aria-label={`Remove ${pill.label} filter`}
          >
            <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor">
              <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
            </svg>
          </button>
        </span>
      ))}
    </div>
  );
});

export default FilterPills;
