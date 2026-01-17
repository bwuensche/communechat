// ActionBar Component - Shows available actions for the current phase

import React from 'react';
import type { SettlersGamePhase, SettlersResourceHand } from '@commune/types';
import { BUILDING_COSTS, TECH_CARD_COST } from '@commune/types';

interface ActionBarProps {
  phase: SettlersGamePhase;
  isCurrentPlayer: boolean;
  resources: SettlersResourceHand;
  canBuildOutpost: boolean;
  canBuildDome: boolean;
  canBuildTube: boolean;
  canBuyTechCard: boolean;
  onRollDice?: () => void;
  onBuildOutpost?: () => void;
  onBuildDome?: () => void;
  onBuildTube?: () => void;
  onBuyTechCard?: () => void;
  onTrade?: () => void;
  onEndTurn?: () => void;
  onMoveDustStorm?: () => void;
  isRolling?: boolean;
}

interface ActionButtonProps {
  label: string;
  icon: string;
  onClick?: () => void;
  disabled?: boolean;
  variant?: 'primary' | 'secondary' | 'warning' | 'success';
  tooltip?: string;
}

const ActionButton: React.FC<ActionButtonProps> = ({
  label,
  icon,
  onClick,
  disabled = false,
  variant = 'secondary',
  tooltip,
}) => {
  const variantStyles = {
    primary: {
      background: 'var(--color-primary-500)',
      color: 'var(--color-neutral-100)',
      border: 'none',
    },
    secondary: {
      background: 'var(--color-bg-surface)',
      color: 'var(--color-text-primary)',
      border: '1px solid var(--color-border-subtle)',
    },
    warning: {
      background: 'var(--color-warning-500)',
      color: 'var(--color-neutral-900)',
      border: 'none',
    },
    success: {
      background: 'var(--color-success-500)',
      color: 'var(--color-neutral-100)',
      border: 'none',
    },
  };

  const styles = variantStyles[variant];

  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={tooltip}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 'var(--space-1)',
        padding: 'var(--space-2) var(--space-3)',
        borderRadius: 'var(--radius-default)',
        fontFamily: 'var(--font-body)',
        fontSize: 'var(--text-xs)',
        fontWeight: 'var(--font-medium)',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.5 : 1,
        transition: 'all var(--duration-fast) var(--ease-smooth)',
        minWidth: '70px',
        ...styles,
      }}
    >
      <span style={{ fontSize: 'var(--text-lg)' }}>{icon}</span>
      <span>{label}</span>
    </button>
  );
};

const canAfford = (resources: SettlersResourceHand, cost: Partial<SettlersResourceHand>): boolean => {
  return (Object.keys(cost) as Array<keyof SettlersResourceHand>).every(
    (resource) => resources[resource] >= (cost[resource] ?? 0)
  );
};

export const ActionBar: React.FC<ActionBarProps> = ({
  phase,
  isCurrentPlayer,
  resources,
  canBuildOutpost,
  canBuildDome,
  canBuildTube,
  canBuyTechCard,
  onRollDice,
  onBuildOutpost,
  onBuildDome,
  onBuildTube,
  onBuyTechCard,
  onTrade,
  onEndTurn,
  onMoveDustStorm,
  isRolling = false,
}) => {
  const isWaitingPhase = !isCurrentPlayer;
  const canAffordOutpost = canAfford(resources, BUILDING_COSTS.outpost);
  const canAffordDome = canAfford(resources, BUILDING_COSTS.dome);
  const canAffordTube = canAfford(resources, BUILDING_COSTS.tube);
  const canAffordTechCard = canAfford(resources, TECH_CARD_COST);

  // Phase-specific message
  const getPhaseMessage = (): string => {
    if (!isCurrentPlayer) {
      return 'Waiting for other player...';
    }

    switch (phase) {
      case 'setup_initial_placement':
        return 'Place your initial outpost and tube';
      case 'roll_dice':
        return 'Roll the dice to start your turn';
      case 'dust_storm_discard':
        return 'Players must discard resources';
      case 'dust_storm_move':
        return 'Move the dust storm to a new hex';
      case 'resource_collection':
        return 'Collecting resources...';
      case 'trading':
      case 'building':
        return 'Trade and build, then end your turn';
      case 'turn_end':
        return 'End your turn';
      case 'game_over':
        return 'Game Over!';
      default:
        return '';
    }
  };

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
      {/* Phase indicator */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <span
          style={{
            fontSize: 'var(--text-sm)',
            color: 'var(--color-text-secondary)',
          }}
        >
          {getPhaseMessage()}
        </span>
        <span
          style={{
            fontSize: 'var(--text-xs)',
            color: 'var(--color-text-muted)',
            fontFamily: 'var(--font-mono)',
            padding: 'var(--space-0-5) var(--space-1)',
            background: 'var(--color-bg-surface)',
            borderRadius: 'var(--radius-sm)',
          }}
        >
          {phase.replace(/_/g, ' ')}
        </span>
      </div>

      {/* Action buttons */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 'var(--space-2)',
          justifyContent: 'center',
        }}
      >
        {/* Roll Dice - only in roll_dice phase */}
        {phase === 'roll_dice' && isCurrentPlayer && (
          <ActionButton
            label={isRolling ? 'Rolling...' : 'Roll'}
            icon="🎲"
            onClick={onRollDice}
            disabled={isRolling}
            variant="primary"
          />
        )}

        {/* Move Dust Storm - only in dust_storm_move phase */}
        {phase === 'dust_storm_move' && isCurrentPlayer && (
          <ActionButton
            label="Move Storm"
            icon="🌪️"
            onClick={onMoveDustStorm}
            variant="warning"
            tooltip="Click on a hex to move the dust storm"
          />
        )}

        {/* Build actions - only in building/trading phase */}
        {(phase === 'trading' || phase === 'building') && isCurrentPlayer && (
          <>
            <ActionButton
              label="Outpost"
              icon="🏠"
              onClick={onBuildOutpost}
              disabled={!canBuildOutpost || !canAffordOutpost}
              tooltip={!canAffordOutpost ? 'Not enough resources' : !canBuildOutpost ? 'No valid locations' : 'Build an outpost'}
            />
            <ActionButton
              label="Dome"
              icon="🏛️"
              onClick={onBuildDome}
              disabled={!canBuildDome || !canAffordDome}
              tooltip={!canAffordDome ? 'Not enough resources' : !canBuildDome ? 'No outpost to upgrade' : 'Upgrade to dome'}
            />
            <ActionButton
              label="Tube"
              icon="🔗"
              onClick={onBuildTube}
              disabled={!canBuildTube || !canAffordTube}
              tooltip={!canAffordTube ? 'Not enough resources' : !canBuildTube ? 'No valid locations' : 'Build a tube'}
            />
            <ActionButton
              label="Tech Card"
              icon="🃏"
              onClick={onBuyTechCard}
              disabled={!canBuyTechCard || !canAffordTechCard}
              tooltip={!canAffordTechCard ? 'Not enough resources' : 'Buy a technology card'}
            />
            <ActionButton
              label="Trade"
              icon="🔄"
              onClick={onTrade}
              variant="secondary"
              tooltip="Trade with other players or the bank"
            />
          </>
        )}

        {/* End Turn - available in trading/building phase */}
        {(phase === 'trading' || phase === 'building') && isCurrentPlayer && (
          <ActionButton
            label="End Turn"
            icon="✅"
            onClick={onEndTurn}
            variant="success"
          />
        )}
      </div>

      {/* Waiting overlay */}
      {isWaitingPhase && phase !== 'game_over' && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 'var(--space-2)',
            padding: 'var(--space-2)',
            background: 'var(--color-bg-surface)',
            borderRadius: 'var(--radius-sm)',
          }}
        >
          <div
            style={{
              width: '8px',
              height: '8px',
              borderRadius: '50%',
              background: 'var(--color-primary-500)',
              animation: 'pulse 1.5s ease-in-out infinite',
            }}
          />
          <span
            style={{
              fontSize: 'var(--text-sm)',
              color: 'var(--color-text-muted)',
            }}
          >
            Waiting...
          </span>
        </div>
      )}

      <style>
        {`
          @keyframes pulse {
            0%, 100% { opacity: 1; }
            50% { opacity: 0.4; }
          }
        `}
      </style>
    </div>
  );
};

export default ActionBar;
