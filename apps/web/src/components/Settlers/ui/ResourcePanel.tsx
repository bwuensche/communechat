// ResourcePanel Component - Displays player resources

import React from 'react';
import type { SettlersResourceHand, SettlersResourceType } from '@commune/types';
import { RESOURCE_CONFIG } from '@commune/types';

interface ResourcePanelProps {
  resources: SettlersResourceHand;
  tradeRatios?: Record<SettlersResourceType, number>;
  showRatios?: boolean;
  compact?: boolean;
}

const RESOURCE_ORDER: SettlersResourceType[] = [
  'water',
  'energy',
  'minerals',
  'oxygen',
  'carbon',
];

export const ResourcePanel: React.FC<ResourcePanelProps> = ({
  resources,
  tradeRatios,
  showRatios = false,
  compact = false,
}) => {
  const totalResources = Object.values(resources).reduce((sum, n) => sum + n, 0);

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: compact ? 'row' : 'column',
        gap: compact ? 'var(--space-2)' : 'var(--space-3)',
        padding: 'var(--space-3)',
        background: 'var(--color-bg-elevated)',
        borderRadius: 'var(--radius-default)',
        border: '1px solid var(--color-border-subtle)',
      }}
    >
      {!compact && (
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
              color: 'var(--color-text-secondary)',
              fontFamily: 'var(--font-display)',
            }}
          >
            Resources
          </span>
          <span
            style={{
              fontSize: 'var(--text-xs)',
              color: 'var(--color-text-muted)',
              fontFamily: 'var(--font-mono)',
            }}
          >
            Total: {totalResources}
          </span>
        </div>
      )}

      <div
        style={{
          display: 'flex',
          flexDirection: compact ? 'row' : 'column',
          gap: compact ? 'var(--space-3)' : 'var(--space-2)',
        }}
      >
        {RESOURCE_ORDER.map((resource) => {
          const config = RESOURCE_CONFIG[resource];
          const count = resources[resource];
          const ratio = tradeRatios?.[resource];

          return (
            <div
              key={resource}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--space-2)',
                padding: compact ? '0' : 'var(--space-1) var(--space-2)',
                borderRadius: 'var(--radius-sm)',
                background: compact ? 'transparent' : 'var(--color-bg-surface)',
              }}
            >
              {/* Resource icon */}
              <span style={{ fontSize: compact ? 'var(--text-base)' : 'var(--text-lg)' }}>
                {config.emoji}
              </span>

              {/* Count */}
              <span
                style={{
                  fontSize: compact ? 'var(--text-sm)' : 'var(--text-base)',
                  fontWeight: 'var(--font-semibold)',
                  color: count > 0 ? 'var(--color-text-primary)' : 'var(--color-text-muted)',
                  fontFamily: 'var(--font-mono)',
                  minWidth: '1.5rem',
                  textAlign: 'center',
                }}
              >
                {count}
              </span>

              {/* Label (non-compact only) */}
              {!compact && (
                <span
                  style={{
                    fontSize: 'var(--text-sm)',
                    color: 'var(--color-text-secondary)',
                    flex: 1,
                  }}
                >
                  {config.label}
                </span>
              )}

              {/* Trade ratio (if showing) */}
              {showRatios && ratio && !compact && (
                <span
                  style={{
                    fontSize: 'var(--text-xs)',
                    color: 'var(--color-text-muted)',
                    fontFamily: 'var(--font-mono)',
                    padding: 'var(--space-0-5) var(--space-1)',
                    background: 'var(--color-bg-tertiary)',
                    borderRadius: 'var(--radius-sm)',
                  }}
                >
                  {ratio}:1
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

/**
 * Mini resource display for inline use
 */
interface MiniResourceProps {
  resource: SettlersResourceType;
  count: number;
}

export const MiniResource: React.FC<MiniResourceProps> = ({ resource, count }) => {
  const config = RESOURCE_CONFIG[resource];

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 'var(--space-1)',
        padding: 'var(--space-0-5) var(--space-1)',
        background: 'var(--color-bg-surface)',
        borderRadius: 'var(--radius-sm)',
        fontSize: 'var(--text-sm)',
      }}
    >
      <span>{config.emoji}</span>
      <span
        style={{
          fontWeight: 'var(--font-medium)',
          fontFamily: 'var(--font-mono)',
        }}
      >
        {count}
      </span>
    </span>
  );
};

/**
 * Resource cost display
 */
interface ResourceCostProps {
  cost: Partial<SettlersResourceHand>;
  playerResources?: SettlersResourceHand;
}

export const ResourceCost: React.FC<ResourceCostProps> = ({
  cost,
  playerResources,
}) => {
  return (
    <div
      style={{
        display: 'flex',
        gap: 'var(--space-1)',
        flexWrap: 'wrap',
      }}
    >
      {RESOURCE_ORDER.filter((r) => cost[r] && cost[r]! > 0).map((resource) => {
        const config = RESOURCE_CONFIG[resource];
        const amount = cost[resource] || 0;
        const hasEnough = !playerResources || playerResources[resource] >= amount;

        return (
          <span
            key={resource}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 'var(--space-0-5)',
              padding: 'var(--space-0-5) var(--space-1)',
              background: hasEnough ? 'var(--color-bg-surface)' : 'rgba(239, 68, 68, 0.1)',
              borderRadius: 'var(--radius-sm)',
              fontSize: 'var(--text-xs)',
              color: hasEnough ? 'var(--color-text-primary)' : 'var(--color-error-500)',
              border: hasEnough ? 'none' : '1px solid var(--color-error-500)',
            }}
          >
            <span>{config.emoji}</span>
            <span style={{ fontFamily: 'var(--font-mono)' }}>{amount}</span>
          </span>
        );
      })}
    </div>
  );
};

export default ResourcePanel;
