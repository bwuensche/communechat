/**
 * Filter Panel Component
 * Collapsible sidebar for advanced filtering with multiple filter types
 *
 * @example
 * <FilterPanel
 *   filters={[
 *     { key: 'status', type: 'select', label: 'Status', options: [...] },
 *     { key: 'date', type: 'date-range', label: 'Date Range' },
 *   ]}
 *   values={filterValues}
 *   onChange={setFilterValues}
 * />
 */

import { useState, useCallback, memo, useId } from "react";
import { FilterPills } from "./FilterPills";
import styles from "./FilterPanel.module.css";

// ============================================================================
// Types
// ============================================================================

export interface FilterOption {
  value: string;
  label: string;
  count?: number;
}

export interface FilterDefinition {
  key: string;
  label: string;
  type: "select" | "multi-select" | "date-range" | "boolean" | "search";
  options?: FilterOption[];
  placeholder?: string;
}

export interface FilterValues {
  [key: string]: string | string[] | boolean | DateRange | undefined;
}

export interface DateRange {
  start: string;
  end: string;
}

export interface FilterPreset {
  id: string;
  name: string;
  values: FilterValues;
}

interface FilterPanelProps {
  /** Filter definitions */
  filters: FilterDefinition[];
  /** Current filter values */
  values: FilterValues;
  /** Change handler */
  onChange: (values: FilterValues) => void;
  /** Collapsible panel */
  collapsible?: boolean;
  /** Initial collapsed state */
  defaultCollapsed?: boolean;
  /** Saved presets */
  presets?: FilterPreset[];
  /** Save preset handler */
  onSavePreset?: (name: string, values: FilterValues) => void;
  /** Delete preset handler */
  onDeletePreset?: (id: string) => void;
  /** Title text */
  title?: string;
}

// ============================================================================
// Icons
// ============================================================================

function FilterIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
    </svg>
  );
}

function ChevronIcon({ direction }: { direction: "up" | "down" }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      style={{ transform: direction === "up" ? "rotate(180deg)" : undefined }}
    >
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <circle cx="11" cy="11" r="8" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
  );
}

function CalendarIcon() {
  return (
    <svg
      width="16"
      height="16"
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

function SaveIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
      <polyline points="17 21 17 13 7 13 7 21" />
      <polyline points="7 3 7 8 15 8" />
    </svg>
  );
}

// ============================================================================
// Sub-Components
// ============================================================================

interface SelectFilterProps {
  filter: FilterDefinition;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
}

const SelectFilter = memo(function SelectFilter({
  filter,
  value,
  onChange,
}: SelectFilterProps) {
  const id = useId();

  return (
    <div className={styles.filterField}>
      <label htmlFor={id} className={styles.filterLabel}>
        {filter.label}
      </label>
      <select
        id={id}
        className={styles.select}
        value={value || ""}
        onChange={(e) => onChange(e.target.value || undefined)}
      >
        <option value="">{filter.placeholder || "All"}</option>
        {filter.options?.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
            {opt.count !== undefined && ` (${opt.count})`}
          </option>
        ))}
      </select>
    </div>
  );
});

interface MultiSelectFilterProps {
  filter: FilterDefinition;
  value: string[] | undefined;
  onChange: (value: string[] | undefined) => void;
}

const MultiSelectFilter = memo(function MultiSelectFilter({
  filter,
  value = [],
  onChange,
}: MultiSelectFilterProps) {
  const toggleOption = (optValue: string) => {
    if (value.includes(optValue)) {
      const newValue = value.filter((v) => v !== optValue);
      onChange(newValue.length > 0 ? newValue : undefined);
    } else {
      onChange([...value, optValue]);
    }
  };

  return (
    <div className={styles.filterField}>
      <span className={styles.filterLabel}>{filter.label}</span>
      <div className={styles.checkboxGroup}>
        {filter.options?.map((opt) => (
          <label key={opt.value} className={styles.checkbox}>
            <input
              type="checkbox"
              checked={value.includes(opt.value)}
              onChange={() => toggleOption(opt.value)}
            />
            <span className={styles.checkboxBox} />
            <span className={styles.checkboxLabel}>
              {opt.label}
              {opt.count !== undefined && (
                <span className={styles.checkboxCount}>({opt.count})</span>
              )}
            </span>
          </label>
        ))}
      </div>
    </div>
  );
});

interface DateRangeFilterProps {
  filter: FilterDefinition;
  value: DateRange | undefined;
  onChange: (value: DateRange | undefined) => void;
}

const DateRangeFilter = memo(function DateRangeFilter({
  filter,
  value,
  onChange,
}: DateRangeFilterProps) {
  const startId = useId();
  const endId = useId();

  const handleStartChange = (start: string) => {
    if (!start && !value?.end) {
      onChange(undefined);
    } else {
      onChange({ start, end: value?.end || "" });
    }
  };

  const handleEndChange = (end: string) => {
    if (!end && !value?.start) {
      onChange(undefined);
    } else {
      onChange({ start: value?.start || "", end });
    }
  };

  return (
    <div className={styles.filterField}>
      <span className={styles.filterLabel}>{filter.label}</span>
      <div className={styles.dateRange}>
        <div className={styles.dateInput}>
          <CalendarIcon />
          <input
            id={startId}
            type="date"
            value={value?.start || ""}
            onChange={(e) => handleStartChange(e.target.value)}
            placeholder="Start date"
          />
        </div>
        <span className={styles.dateSeparator}>to</span>
        <div className={styles.dateInput}>
          <CalendarIcon />
          <input
            id={endId}
            type="date"
            value={value?.end || ""}
            onChange={(e) => handleEndChange(e.target.value)}
            placeholder="End date"
          />
        </div>
      </div>
    </div>
  );
});

interface BooleanFilterProps {
  filter: FilterDefinition;
  value: boolean | undefined;
  onChange: (value: boolean | undefined) => void;
}

const BooleanFilter = memo(function BooleanFilter({
  filter,
  value,
  onChange,
}: BooleanFilterProps) {
  const id = useId();

  return (
    <div className={styles.filterField}>
      <label className={styles.toggle}>
        <input
          id={id}
          type="checkbox"
          checked={value || false}
          onChange={(e) => onChange(e.target.checked || undefined)}
        />
        <span className={styles.toggleTrack}>
          <span className={styles.toggleThumb} />
        </span>
        <span className={styles.toggleLabel}>{filter.label}</span>
      </label>
    </div>
  );
});

interface SearchFilterProps {
  filter: FilterDefinition;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
}

const SearchFilter = memo(function SearchFilter({
  filter,
  value,
  onChange,
}: SearchFilterProps) {
  const id = useId();

  return (
    <div className={styles.filterField}>
      <label htmlFor={id} className={styles.filterLabel}>
        {filter.label}
      </label>
      <div className={styles.searchInput}>
        <SearchIcon />
        <input
          id={id}
          type="text"
          value={value || ""}
          onChange={(e) => onChange(e.target.value || undefined)}
          placeholder={filter.placeholder || "Search..."}
        />
      </div>
    </div>
  );
});

// ============================================================================
// Main Component
// ============================================================================

export const FilterPanel = memo(function FilterPanel({
  filters,
  values,
  onChange,
  collapsible = true,
  defaultCollapsed = false,
  presets = [],
  onSavePreset,
  onDeletePreset,
  title = "Filters",
}: FilterPanelProps) {
  const [isCollapsed, setIsCollapsed] = useState(defaultCollapsed);
  const [showSavePreset, setShowSavePreset] = useState(false);
  const [presetName, setPresetName] = useState("");

  const activeFilterCount = Object.values(values).filter((v) => {
    if (Array.isArray(v)) return v.length > 0;
    if (typeof v === "object" && v !== null)
      return !!(v as DateRange).start || !!(v as DateRange).end;
    return v !== undefined && v !== "" && v !== false;
  }).length;

  const handleFilterChange = useCallback(
    (key: string, value: FilterValues[string]) => {
      onChange({ ...values, [key]: value });
    },
    [values, onChange],
  );

  const handleClearAll = useCallback(() => {
    onChange({});
  }, [onChange]);

  const handleRemoveFilter = useCallback(
    (key: string) => {
      const newValues = { ...values };
      delete newValues[key];
      onChange(newValues);
    },
    [values, onChange],
  );

  const handleSavePreset = useCallback(() => {
    if (presetName.trim() && onSavePreset) {
      onSavePreset(presetName.trim(), values);
      setPresetName("");
      setShowSavePreset(false);
    }
  }, [presetName, values, onSavePreset]);

  const handleApplyPreset = useCallback(
    (preset: FilterPreset) => {
      onChange(preset.values);
    },
    [onChange],
  );

  return (
    <div className={`${styles.panel} ${isCollapsed ? styles.collapsed : ""}`}>
      {/* Header */}
      <div className={styles.header}>
        <button
          className={styles.headerToggle}
          onClick={() => collapsible && setIsCollapsed(!isCollapsed)}
          type="button"
          aria-expanded={!isCollapsed}
        >
          <FilterIcon />
          <span className={styles.headerTitle}>{title}</span>
          {activeFilterCount > 0 && (
            <span className={styles.badge}>{activeFilterCount}</span>
          )}
          {collapsible && (
            <span className={styles.chevron}>
              <ChevronIcon direction={isCollapsed ? "down" : "up"} />
            </span>
          )}
        </button>
        {activeFilterCount > 0 && !isCollapsed && (
          <button
            className={styles.clearButton}
            onClick={handleClearAll}
            type="button"
          >
            Clear all
          </button>
        )}
      </div>

      {/* Active Pills */}
      {activeFilterCount > 0 && (
        <FilterPills
          filters={filters}
          values={values}
          onRemove={handleRemoveFilter}
          compact={isCollapsed}
        />
      )}

      {/* Filters */}
      {!isCollapsed && (
        <div className={styles.content}>
          {filters.map((filter) => {
            const value = values[filter.key];

            switch (filter.type) {
              case "select":
                return (
                  <SelectFilter
                    key={filter.key}
                    filter={filter}
                    value={value as string | undefined}
                    onChange={(v) => handleFilterChange(filter.key, v)}
                  />
                );
              case "multi-select":
                return (
                  <MultiSelectFilter
                    key={filter.key}
                    filter={filter}
                    value={value as string[] | undefined}
                    onChange={(v) => handleFilterChange(filter.key, v)}
                  />
                );
              case "date-range":
                return (
                  <DateRangeFilter
                    key={filter.key}
                    filter={filter}
                    value={value as DateRange | undefined}
                    onChange={(v) => handleFilterChange(filter.key, v)}
                  />
                );
              case "boolean":
                return (
                  <BooleanFilter
                    key={filter.key}
                    filter={filter}
                    value={value as boolean | undefined}
                    onChange={(v) => handleFilterChange(filter.key, v)}
                  />
                );
              case "search":
                return (
                  <SearchFilter
                    key={filter.key}
                    filter={filter}
                    value={value as string | undefined}
                    onChange={(v) => handleFilterChange(filter.key, v)}
                  />
                );
              default:
                return null;
            }
          })}

          {/* Presets */}
          {(presets.length > 0 || onSavePreset) && (
            <div className={styles.presets}>
              <div className={styles.presetsHeader}>
                <span className={styles.presetsTitle}>Saved Presets</span>
                {onSavePreset && activeFilterCount > 0 && (
                  <button
                    className={styles.savePresetButton}
                    onClick={() => setShowSavePreset(!showSavePreset)}
                    type="button"
                  >
                    <SaveIcon />
                    Save
                  </button>
                )}
              </div>

              {showSavePreset && (
                <div className={styles.savePresetForm}>
                  <input
                    type="text"
                    value={presetName}
                    onChange={(e) => setPresetName(e.target.value)}
                    placeholder="Preset name..."
                    className={styles.presetNameInput}
                    onKeyDown={(e) => e.key === "Enter" && handleSavePreset()}
                  />
                  <button
                    className={styles.savePresetConfirm}
                    onClick={handleSavePreset}
                    disabled={!presetName.trim()}
                    type="button"
                  >
                    Save
                  </button>
                </div>
              )}

              {presets.length > 0 && (
                <div className={styles.presetList}>
                  {presets.map((preset) => (
                    <div key={preset.id} className={styles.presetItem}>
                      <button
                        className={styles.presetButton}
                        onClick={() => handleApplyPreset(preset)}
                        type="button"
                      >
                        {preset.name}
                      </button>
                      {onDeletePreset && (
                        <button
                          className={styles.presetDelete}
                          onClick={() => onDeletePreset(preset.id)}
                          type="button"
                          aria-label={`Delete ${preset.name}`}
                        >
                          <svg
                            width="10"
                            height="10"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
                          </svg>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
});

export default FilterPanel;
