// TerraformingTrack Component - Displays global terraforming progress

import React from 'react';
import type { TerraformTrackType } from '@commune/types';
import { TERRAFORM_CONFIG, TERRAFORM_VP_PER_CONTRIBUTION } from '@commune/types';

interface TerraformingTrackProps {
  track: Record<TerraformTrackType, number>;
  compact?: boolean;
}

const TRACK_CONFIG: Record<TerraformTrackType, { label: string; emoji: string; color: string }> = {
  temperature: {
    label: 'Temperature',
    emoji: '🌡️',
    color: 'var(--color-error-500)',
  },
  oxygen: {
    label: 'Atmosphere',
    emoji: '💨',
    color: 'var(--color-primary-500)',
  },
  water: {
    label: 'Water',
    emoji: '💧',
    color: 'var(--color-info-500)',
  },
};

const TRACK_ORDER: TerraformTrackType[] = ['temperature', 'oxygen', 'water'];

export const TerraformingTrack: React.FC<TerraformingTrackProps> = ({
  track,
  compact = false,
}) => {

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-3)',
        padding: 'var(--space-3)',
        background: 'var(--color-bg-elevated)',
        borderRadius: 'var(--radius-default)',
        border: '1px solid var(--color-border-subtle)',
      }}
    >
      {/* Header */}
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
            Terraforming Progress
          </span>
          <span
            style={{
              fontSize: 'var(--text-xs)',
              color: 'var(--color-text-muted)',
              fontFamily: 'var(--font-mono)',
            }}
          >
            Global
          </span>
        </div>
      )}

      {/* Tracks */}
      <div
        style={{
          display: 'flex',
          flexDirection: compact ? 'row' : 'column',
          gap: compact ? 'var(--space-4)' : 'var(--space-3)',
        }}
      >
        {TRACK_ORDER.map((type) => {
          const config = TRACK_CONFIG[type];
          const terraformConfig = TERRAFORM_CONFIG[type];
          const level = track[type];
          const maxLevel = terraformConfig.max;
          const percentage = (level / maxLevel) * 100;

          return (
            <div
              key={type}
              style={{
                flex: compact ? 1 : 'none',
                display: 'flex',
                flexDirection: compact ? 'column' : 'row',
                alignItems: compact ? 'center' : 'center',
                gap: 'var(--space-2)',
              }}
            >
              {/* Icon and label */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--space-1)',
                  minWidth: compact ? 'auto' : '100px',
                }}
              >
                <span style={{ fontSize: 'var(--text-base)' }}>{config.emoji}</span>
                {!compact && (
                  <span
                    style={{
                      fontSize: 'var(--text-sm)',
                      color: 'var(--color-text-secondary)',
                    }}
                  >
                    {config.label}
                  </span>
                )}
              </div>

              {/* Progress bar */}
              <div
                style={{
                  flex: compact ? 'none' : 1,
                  width: compact ? '100%' : 'auto',
                  height: compact ? '4px' : '8px',
                  background: 'var(--color-bg-tertiary)',
                  borderRadius: 'var(--radius-sm)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${percentage}%`,
                    height: '100%',
                    background: config.color,
                    borderRadius: 'var(--radius-sm)',
                    transition: 'width var(--duration-normal) var(--ease-smooth)',
                  }}
                />
              </div>

              {/* Level */}
              <span
                style={{
                  fontSize: 'var(--text-xs)',
                  color: 'var(--color-text-muted)',
                  fontFamily: 'var(--font-mono)',
                  minWidth: '2rem',
                  textAlign: 'right',
                }}
              >
                {level}/{maxLevel}
              </span>
            </div>
          );
        })}
      </div>

      {/* Bonus indicator */}
      {!compact && (
        <div
          style={{
            fontSize: 'var(--text-xs)',
            color: 'var(--color-text-muted)',
            textAlign: 'center',
            padding: 'var(--space-1)',
            background: 'var(--color-bg-surface)',
            borderRadius: 'var(--radius-sm)',
          }}
        >
          +{TERRAFORM_VP_PER_CONTRIBUTION} VP per contribution
        </div>
      )}
    </div>
  );
};

/**
 * Mini terraforming display for inline use
 */
interface MiniTerraformingProps {
  track: Record<TerraformTrackType, number>;
}

export const MiniTerraforming: React.FC<MiniTerraformingProps> = ({ track }) => {
  return (
    <div
      style={{
        display: 'flex',
        gap: 'var(--space-2)',
        alignItems: 'center',
      }}
    >
      {TRACK_ORDER.map((type) => {
        const config = TRACK_CONFIG[type];
        const terraformConfig = TERRAFORM_CONFIG[type];
        const level = track[type];
        const maxLevel = terraformConfig.max;
        const percentage = (level / maxLevel) * 100;

        return (
          <div
            key={type}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--space-1)',
            }}
            title={`${config.label}: ${level}/${maxLevel}`}
          >
            <span style={{ fontSize: 'var(--text-sm)' }}>{config.emoji}</span>
            <div
              style={{
                width: '30px',
                height: '4px',
                background: 'var(--color-bg-tertiary)',
                borderRadius: 'var(--radius-sm)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${percentage}%`,
                  height: '100%',
                  background: config.color,
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};

export default TerraformingTrack;
