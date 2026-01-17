// ResourceSelector Component - Select resources for trading

import React from 'react';
import type { SettlersResourceHand, SettlersResourceType } from '@commune/types';
import { RESOURCE_CONFIG } from '@commune/types';

const RESOURCE_ORDER: SettlersResourceType[] = [
  'water',
  'energy',
  'minerals',
  'oxygen',
  'carbon',
];

interface ResourceSelectorProps {
  selected: Partial<SettlersResourceHand>;
  maxAmounts?: SettlersResourceHand;
  onChange: (resources: Partial<SettlersResourceHand>) => void;
  label?: string;
  disabled?: boolean;
  mode?: 'give' | 'receive';
}

export const ResourceSelector: React.FC<ResourceSelectorProps> = ({
  selected,
  maxAmounts,
  onChange,
  label,
  disabled = false,
  mode = 'give',
}) => {
  const handleChange = (resource: SettlersResourceType, delta: number) => {
    const current = selected[resource] || 0;
    const newValue = Math.max(0, current + delta);

    // Check max if giving
    if (maxAmounts && newValue > maxAmounts[resource]) {
      return;
    }

    const newSelected = { ...selected };
    if (newValue === 0) {
      delete newSelected[resource];
    } else {
      newSelected[resource] = newValue;
    }
    onChange(newSelected);
  };

  const totalSelected = Object.values(selected).reduce((sum, n) => sum + (n || 0), 0);

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-2)',
        padding: 'var(--space-3)',
        background: 'var(--color-bg-surface)',
        borderRadius: 'var(--radius-default)',
        border: '1px solid var(--color-border-subtle)',
        opacity: disabled ? 0.5 : 1,
        pointerEvents: disabled ? 'none' : 'auto',
      }}
    >
      {/* Header */}
      {label && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingBottom: 'var(--space-2)',
            borderBottom: '1px solid var(--color-border-subtle)',
          }}
        >
          <span
            style={{
              fontSize: 'var(--text-sm)',
              fontWeight: 'var(--font-semibold)',
              color: mode === 'give' ? 'var(--color-error-500)' : 'var(--color-success-500)',
            }}
          >
            {label}
          </span>
          <span
            style={{
              fontSize: 'var(--text-xs)',
              color: 'var(--color-text-muted)',
              fontFamily: 'var(--font-mono)',
            }}
          >
            Total: {totalSelected}
          </span>
        </div>
      )}

      {/* Resource rows */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--space-2)',
        }}
      >
        {RESOURCE_ORDER.map((resource) => {
          const config = RESOURCE_CONFIG[resource];
          const amount = selected[resource] || 0;
          const max = maxAmounts?.[resource] ?? 99;

          return (
            <div
              key={resource}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--space-2)',
              }}
            >
              {/* Resource info */}
              <span style={{ fontSize: 'var(--text-base)' }}>{config.emoji}</span>
              <span
                style={{
                  fontSize: 'var(--text-sm)',
                  color: 'var(--color-text-secondary)',
                  flex: 1,
                }}
              >
                {config.label}
              </span>

              {/* Max available */}
              {maxAmounts && (
                <span
                  style={{
                    fontSize: 'var(--text-xs)',
                    color: 'var(--color-text-muted)',
                    fontFamily: 'var(--font-mono)',
                  }}
                >
                  ({max})
                </span>
              )}

              {/* Controls */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--space-1)',
                }}
              >
                <button
                  onClick={() => handleChange(resource, -1)}
                  disabled={amount === 0}
                  style={{
                    width: '24px',
                    height: '24px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: 'var(--color-bg-tertiary)',
                    color: amount === 0 ? 'var(--color-text-muted)' : 'var(--color-text-primary)',
                    border: 'none',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: 'var(--text-sm)',
                    cursor: amount === 0 ? 'not-allowed' : 'pointer',
                  }}
                >
                  −
                </button>

                <span
                  style={{
                    width: '32px',
                    textAlign: 'center',
                    fontSize: 'var(--text-sm)',
                    fontWeight: 'var(--font-semibold)',
                    fontFamily: 'var(--font-mono)',
                    color: amount > 0 ? 'var(--color-text-primary)' : 'var(--color-text-muted)',
                  }}
                >
                  {amount}
                </span>

                <button
                  onClick={() => handleChange(resource, 1)}
                  disabled={maxAmounts && amount >= max}
                  style={{
                    width: '24px',
                    height: '24px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: 'var(--color-bg-tertiary)',
                    color: maxAmounts && amount >= max ? 'var(--color-text-muted)' : 'var(--color-text-primary)',
                    border: 'none',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: 'var(--text-sm)',
                    cursor: maxAmounts && amount >= max ? 'not-allowed' : 'pointer',
                  }}
                >
                  +
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

/**
 * Compact resource display for trade summaries
 */
interface ResourceSummaryProps {
  resources: Partial<SettlersResourceHand>;
  mode?: 'give' | 'receive';
}

export const ResourceSummary: React.FC<ResourceSummaryProps> = ({
  resources,
  mode = 'give',
}) => {
  const entries = RESOURCE_ORDER.filter((r) => resources[r] && resources[r]! > 0);

  if (entries.length === 0) {
    return (
      <span
        style={{
          fontSize: 'var(--text-sm)',
          color: 'var(--color-text-muted)',
          fontStyle: 'italic',
        }}
      >
        Nothing selected
      </span>
    );
  }

  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: 'var(--space-1)',
      }}
    >
      {entries.map((resource) => {
        const config = RESOURCE_CONFIG[resource];
        const amount = resources[resource] || 0;

        return (
          <span
            key={resource}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 'var(--space-0-5)',
              padding: 'var(--space-0-5) var(--space-1)',
              background: mode === 'give'
                ? 'rgba(239, 68, 68, 0.1)'
                : 'rgba(34, 197, 94, 0.1)',
              borderRadius: 'var(--radius-sm)',
              fontSize: 'var(--text-sm)',
            }}
          >
            <span>{config.emoji}</span>
            <span
              style={{
                fontWeight: 'var(--font-medium)',
                fontFamily: 'var(--font-mono)',
                color: mode === 'give'
                  ? 'var(--color-error-500)'
                  : 'var(--color-success-500)',
              }}
            >
              {mode === 'give' ? '-' : '+'}{amount}
            </span>
          </span>
        );
      })}
    </div>
  );
};

export default ResourceSelector;
