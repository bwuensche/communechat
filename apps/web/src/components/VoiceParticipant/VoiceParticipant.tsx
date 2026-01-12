// Voice participant component (F006 + F007)

import type { VoiceParticipant as VoiceParticipantType } from '../../stores/voice';
import styles from './VoiceParticipant.module.css';

interface VoiceParticipantProps {
  participant: VoiceParticipantType;
  isCurrentUser?: boolean;
}

export function VoiceParticipant({ participant, isCurrentUser }: VoiceParticipantProps) {
  const { username, muted, deafened, speaking, streaming } = participant;

  return (
    <div className={`${styles.participant} ${speaking ? styles.speaking : ''}`}>
      <div className={styles.avatar}>
        <span className={styles.avatarText}>
          {username.charAt(0).toUpperCase()}
        </span>
        {speaking && <div className={styles.speakingRing} />}
      </div>
      <span className={styles.username}>
        {username}
        {isCurrentUser && <span className={styles.youBadge}>(You)</span>}
      </span>
      <div className={styles.icons}>
        {/* Screen share indicator (F007) */}
        {streaming && (
          <span className={styles.streamingIcon} title="Sharing screen">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
              <path d="M20 18c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2H4c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2H0v2h24v-2h-4zM4 6h16v10H4V6z" />
            </svg>
          </span>
        )}
        {muted && (
          <span className={styles.icon} title="Muted">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
              <path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z" />
            </svg>
          </span>
        )}
        {deafened && (
          <span className={styles.icon} title="Deafened">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
              <path d="M4.34 2.93L2.93 4.34 7.29 8.7 7 9H3v6h4l5 5v-6.59l4.18 4.18c-.65.49-1.38.88-2.18 1.11v2.06a8.94 8.94 0 003.61-1.74l2.05 2.05 1.41-1.41L4.34 2.93zM12 4L9.91 6.09 12 8.18V4zm9-2v20l-5-5H6l1.41-1.41L21 2z" />
            </svg>
          </span>
        )}
      </div>
    </div>
  );
}
