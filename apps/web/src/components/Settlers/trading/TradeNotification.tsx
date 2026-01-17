// TradeNotification Component - Incoming trade request notifications

import React from 'react';
import type { SettlersResourceHand, SettlersPlayerState } from '@commune/types';
import { ResourceSummary } from './ResourceSelector';

interface TradeNotificationProps {
  tradeId: string;
  fromPlayer: SettlersPlayerState;
  offer: Partial<SettlersResourceHand>;
  request: Partial<SettlersResourceHand>;
  isBroadcast: boolean;
  onAccept: (tradeId: string) => void;
  onReject: (tradeId: string) => void;
  onCounter?: (tradeId: string) => void;
}

export const TradeNotification: React.FC<TradeNotificationProps> = ({
  tradeId,
  fromPlayer,
  offer,
  request,
  isBroadcast,
  onAccept,
  onReject,
  onCounter,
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
        border: `2px solid ${fromPlayer.color}`,
        animation: 'slideIn 0.3s ease-out',
      }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--space-2)',
        }}
      >
        <div
          style={{
            width: '10px',
            height: '10px',
            borderRadius: '50%',
            background: fromPlayer.color,
          }}
        />
        <span
          style={{
            fontSize: 'var(--text-sm)',
            fontWeight: 'var(--font-semibold)',
            color: 'var(--color-text-primary)',
          }}
        >
          {fromPlayer.username}
        </span>
        <span
          style={{
            fontSize: 'var(--text-xs)',
            color: 'var(--color-text-muted)',
          }}
        >
          {isBroadcast ? 'broadcast a trade' : 'wants to trade'}
        </span>
      </div>

      {/* Trade details */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--space-3)',
          padding: 'var(--space-2)',
          background: 'var(--color-bg-surface)',
          borderRadius: 'var(--radius-sm)',
        }}
      >
        <div style={{ flex: 1 }}>
          <p
            style={{
              fontSize: 'var(--text-xs)',
              color: 'var(--color-success-500)',
              marginBottom: 'var(--space-1)',
            }}
          >
            You receive:
          </p>
          <ResourceSummary resources={offer} mode="receive" />
        </div>

        <span
          style={{
            fontSize: 'var(--text-lg)',
            color: 'var(--color-text-muted)',
          }}
        >
          ⇄
        </span>

        <div style={{ flex: 1 }}>
          <p
            style={{
              fontSize: 'var(--text-xs)',
              color: 'var(--color-error-500)',
              marginBottom: 'var(--space-1)',
            }}
          >
            You give:
          </p>
          <ResourceSummary resources={request} mode="give" />
        </div>
      </div>

      {/* Actions */}
      <div
        style={{
          display: 'flex',
          gap: 'var(--space-2)',
          justifyContent: 'flex-end',
        }}
      >
        <button
          onClick={() => onReject(tradeId)}
          style={{
            padding: 'var(--space-1) var(--space-3)',
            background: 'var(--color-bg-surface)',
            color: 'var(--color-text-secondary)',
            border: '1px solid var(--color-border-subtle)',
            borderRadius: 'var(--radius-default)',
            fontFamily: 'var(--font-body)',
            fontWeight: 'var(--font-medium)',
            fontSize: 'var(--text-xs)',
            cursor: 'pointer',
          }}
        >
          Decline
        </button>

        {onCounter && (
          <button
            onClick={() => onCounter(tradeId)}
            style={{
              padding: 'var(--space-1) var(--space-3)',
              background: 'var(--color-bg-surface)',
              color: 'var(--color-warning-500)',
              border: '1px solid var(--color-warning-500)',
              borderRadius: 'var(--radius-default)',
              fontFamily: 'var(--font-body)',
              fontWeight: 'var(--font-medium)',
              fontSize: 'var(--text-xs)',
              cursor: 'pointer',
            }}
          >
            Counter
          </button>
        )}

        <button
          onClick={() => onAccept(tradeId)}
          style={{
            padding: 'var(--space-1) var(--space-3)',
            background: 'var(--color-success-500)',
            color: 'var(--color-neutral-100)',
            border: 'none',
            borderRadius: 'var(--radius-default)',
            fontFamily: 'var(--font-body)',
            fontWeight: 'var(--font-semibold)',
            fontSize: 'var(--text-xs)',
            cursor: 'pointer',
          }}
        >
          Accept
        </button>
      </div>

      <style>
        {`
          @keyframes slideIn {
            from {
              opacity: 0;
              transform: translateY(-10px);
            }
            to {
              opacity: 1;
              transform: translateY(0);
            }
          }
        `}
      </style>
    </div>
  );
};

/**
 * Container for multiple trade notifications
 */
interface TradeNotificationListProps {
  notifications: Array<{
    tradeId: string;
    fromPlayer: SettlersPlayerState;
    offer: Partial<SettlersResourceHand>;
    request: Partial<SettlersResourceHand>;
    isBroadcast: boolean;
  }>;
  onAccept: (tradeId: string) => void;
  onReject: (tradeId: string) => void;
  onCounter?: (tradeId: string) => void;
}

export const TradeNotificationList: React.FC<TradeNotificationListProps> = ({
  notifications,
  onAccept,
  onReject,
  onCounter,
}) => {
  if (notifications.length === 0) return null;

  return (
    <div
      style={{
        position: 'fixed',
        top: 'var(--space-4)',
        right: 'var(--space-4)',
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-2)',
        maxWidth: '350px',
        zIndex: 1200,
      }}
    >
      {notifications.map((notification) => (
        <TradeNotification
          key={notification.tradeId}
          {...notification}
          onAccept={onAccept}
          onReject={onReject}
          onCounter={onCounter}
        />
      ))}
    </div>
  );
};

/**
 * Outgoing trade status indicator
 */
interface OutgoingTradeStatusProps {
  targetPlayer?: SettlersPlayerState;
  offer: Partial<SettlersResourceHand>;
  request: Partial<SettlersResourceHand>;
  status: 'pending' | 'accepted' | 'rejected' | 'countered';
  onCancel: () => void;
}

export const OutgoingTradeStatus: React.FC<OutgoingTradeStatusProps> = ({
  targetPlayer,
  offer,
  request,
  status,
  onCancel,
}) => {
  const statusConfig = {
    pending: { label: 'Pending...', color: 'var(--color-warning-500)' },
    accepted: { label: 'Accepted!', color: 'var(--color-success-500)' },
    rejected: { label: 'Rejected', color: 'var(--color-error-500)' },
    countered: { label: 'Counter offer', color: 'var(--color-primary-500)' },
  };

  const config = statusConfig[status];

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--space-2)',
        padding: 'var(--space-2) var(--space-3)',
        background: 'var(--color-bg-elevated)',
        borderRadius: 'var(--radius-default)',
        border: '1px solid var(--color-border-subtle)',
      }}
    >
      <div
        style={{
          width: '8px',
          height: '8px',
          borderRadius: '50%',
          background: config.color,
          animation: status === 'pending' ? 'pulse 1.5s ease-in-out infinite' : 'none',
        }}
      />

      <span
        style={{
          fontSize: 'var(--text-sm)',
          color: 'var(--color-text-secondary)',
        }}
      >
        Trade {targetPlayer ? `with ${targetPlayer.username}` : 'broadcast'}:
      </span>

      <span
        style={{
          fontSize: 'var(--text-sm)',
          fontWeight: 'var(--font-medium)',
          color: config.color,
        }}
      >
        {config.label}
      </span>

      {status === 'pending' && (
        <button
          onClick={onCancel}
          style={{
            marginLeft: 'auto',
            padding: 'var(--space-0-5) var(--space-2)',
            background: 'transparent',
            color: 'var(--color-text-muted)',
            border: '1px solid var(--color-border-subtle)',
            borderRadius: 'var(--radius-sm)',
            fontSize: 'var(--text-xs)',
            cursor: 'pointer',
          }}
        >
          Cancel
        </button>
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

export default TradeNotification;
