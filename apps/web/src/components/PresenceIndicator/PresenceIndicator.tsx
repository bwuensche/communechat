// PresenceIndicator component (F008)
// Displays a colored dot indicating user's online status

import type { PresenceStatus } from '@commune/types';
import styles from './PresenceIndicator.module.css';

interface PresenceIndicatorProps {
  status: PresenceStatus;
  size?: 'sm' | 'md' | 'lg';
  showBorder?: boolean;
  className?: string;
}

export function PresenceIndicator({
  status,
  size = 'md',
  showBorder = true,
  className = '',
}: PresenceIndicatorProps) {
  const statusClass = styles[status] || styles.offline;
  const sizeClass = styles[size];
  const borderClass = showBorder ? styles.withBorder : '';

  return (
    <span
      className={`${styles.indicator} ${statusClass} ${sizeClass} ${borderClass} ${className}`}
      role="status"
      aria-label={getStatusLabel(status)}
      title={getStatusLabel(status)}
    />
  );
}

function getStatusLabel(status: PresenceStatus): string {
  switch (status) {
    case 'online':
      return 'Online';
    case 'idle':
      return 'Idle';
    case 'dnd':
      return 'Do Not Disturb';
    case 'offline':
    default:
      return 'Offline';
  }
}
