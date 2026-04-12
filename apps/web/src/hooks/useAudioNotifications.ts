// Audio notification event handlers (F018)
//
// Sets up WebSocket event handlers to trigger notification sounds.
// Follows the setupPresenceHandlers pattern.

import { useWebSocketStore } from "../stores/websocket";
import { useAudioStore } from "../stores/audio";
import { useAuthStore } from "../stores/auth";
import { useChannelStore } from "../stores/channels";
import { useDMStore } from "../stores/dms";
import { useVoiceStore } from "../stores/voice";
import { audioService } from "../services/audio";

// Message event from WebSocket
interface MessageNewEvent {
  type: "message:new";
  message: {
    id: string;
    channelId: string;
    content: string;
    author: {
      id: string;
      username: string;
    };
  };
}

// DM message event
interface DMMessageNewEvent {
  type: "dm:message:new";
  message: {
    id: string;
    conversationId: string;
    content: string;
    author: {
      id: string;
      username: string;
    };
  };
}

// Voice events
interface VoiceJoinEvent {
  type: "voice:join";
  channelId: string;
  userId: string;
  username: string;
}

interface VoiceLeaveEvent {
  type: "voice:leave";
  channelId: string;
  userId: string;
}

// Reaction event
interface ReactionAddedEvent {
  type: "reaction:added";
  messageId: string;
  channelId: string;
  emoji: string;
  userId: string;
}

// Thread reply event
interface ThreadReplyEvent {
  type: "thread:reply";
  threadId: string;
  channelId: string;
  message: {
    id: string;
    author: {
      id: string;
    };
  };
  creatorId: string;
  participantIds: string[];
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Check if user is mentioned in message content
 */
function checkForMention(content: string, username: string): boolean {
  const mentionPattern = new RegExp(
    `@${escapeRegExp(username)}\\b|@everyone\\b`,
    "i",
  );
  return mentionPattern.test(content);
}

/**
 * Check if the window/tab is currently focused
 */
function isWindowFocused(): boolean {
  return document.visibilityState === "visible" && document.hasFocus();
}

/**
 * Setup audio notification handlers for WebSocket events.
 * Call this after WebSocket connects.
 *
 * @returns Cleanup function to remove handlers
 */
export function setupAudioNotifications(): () => void {
  const { addHandler, removeHandler } = useWebSocketStore.getState();
  const { playSound } = useAudioStore.getState();

  // Handler for new channel messages
  const onMessageNew = (data: unknown) => {
    const event = data as MessageNewEvent;
    const currentUser = useAuthStore.getState().user;
    const currentChannel = useChannelStore.getState().currentChannel;

    // Skip own messages
    if (currentUser && event.message.author.id === currentUser.id) {
      return;
    }

    // Check for mentions first (higher priority)
    if (
      currentUser &&
      checkForMention(event.message.content, currentUser.username)
    ) {
      playSound("mention:received");
      return;
    }

    // Play receive sound if channel is not active or window is not focused
    const isActiveChannel = currentChannel?.id === event.message.channelId;
    if (!isActiveChannel || !isWindowFocused()) {
      playSound("message:received");
    }
  };

  // Handler for new DM messages
  const onDMMessageNew = (data: unknown) => {
    const event = data as DMMessageNewEvent;
    const currentUser = useAuthStore.getState().user;
    const currentConversationId = useDMStore.getState().currentConversationId;

    // Skip own messages
    if (currentUser && event.message.author.id === currentUser.id) {
      return;
    }

    // Play DM sound if conversation is not active or window is not focused
    const isActiveConversation =
      currentConversationId === event.message.conversationId;
    if (!isActiveConversation || !isWindowFocused()) {
      playSound("dm:received");
    }
  };

  // Handler for voice channel joins
  const onVoiceJoin = (data: unknown) => {
    const event = data as VoiceJoinEvent;
    const currentUser = useAuthStore.getState().user;
    const voiceChannelId = useVoiceStore.getState().currentChannelId;

    // Skip own joins (we have a separate connected sound)
    if (currentUser && event.userId === currentUser.id) {
      return;
    }

    // Only play if user is in the same voice channel
    if (voiceChannelId === event.channelId) {
      playSound("voice:join");
    }
  };

  // Handler for voice channel leaves
  const onVoiceLeave = (data: unknown) => {
    const event = data as VoiceLeaveEvent;
    const currentUser = useAuthStore.getState().user;
    const voiceChannelId = useVoiceStore.getState().currentChannelId;

    // Skip own leaves
    if (currentUser && event.userId === currentUser.id) {
      return;
    }

    // Only play if user is in the same voice channel
    if (voiceChannelId === event.channelId) {
      playSound("voice:leave");
    }
  };

  // Handler for reactions on own messages
  const onReactionAdded = (data: unknown) => {
    const event = data as ReactionAddedEvent;
    const currentUser = useAuthStore.getState().user;

    // Skip own reactions
    if (currentUser && event.userId === currentUser.id) {
      return;
    }

    // Note: We'd need to check if the message belongs to current user
    // This would require looking up the message in the store
    // For now, we'll play the sound for all reactions and let rate limiting handle spam
    playSound("reaction:received");
  };

  // Handler for thread replies
  const onThreadReply = (data: unknown) => {
    const event = data as ThreadReplyEvent;
    const currentUser = useAuthStore.getState().user;

    if (!currentUser) return;

    // Skip own replies
    if (event.message.author.id === currentUser.id) {
      return;
    }

    // Play sound if user is the thread creator or a participant
    if (
      event.creatorId === currentUser.id ||
      event.participantIds?.includes(currentUser.id)
    ) {
      playSound("thread:reply");
    }
  };

  // Register handlers
  addHandler("message:new", onMessageNew);
  addHandler("dm:message:new", onDMMessageNew);
  addHandler("voice:join", onVoiceJoin);
  addHandler("voice:leave", onVoiceLeave);
  addHandler("reaction:added", onReactionAdded);
  addHandler("thread:reply", onThreadReply);

  // Return cleanup function
  return () => {
    removeHandler("message:new", onMessageNew);
    removeHandler("dm:message:new", onDMMessageNew);
    removeHandler("voice:join", onVoiceJoin);
    removeHandler("voice:leave", onVoiceLeave);
    removeHandler("reaction:added", onReactionAdded);
    removeHandler("thread:reply", onThreadReply);
  };
}

/**
 * Play the message sent sound.
 * Call this after successfully sending a message.
 */
export function playMessageSentSound(): void {
  const { playSound } = useAudioStore.getState();
  playSound("message:sent");
}

/**
 * Play the voice connected sound.
 * Call this after successfully joining a voice channel.
 */
export function playVoiceConnectedSound(): void {
  const { playSound } = useAudioStore.getState();
  playSound("voice:connected");
}

/**
 * Play the upload complete sound.
 * Call this after a file upload finishes.
 */
export function playUploadCompleteSound(): void {
  const { playSound } = useAudioStore.getState();
  playSound("upload:complete");
}

/**
 * Play the error sound.
 * Call this when an error occurs.
 */
export function playErrorSound(): void {
  const { playSound } = useAudioStore.getState();
  playSound("error");
}

/**
 * Initialize audio on user interaction.
 * Call this on the first click/keypress to unlock the audio context.
 */
export function initAudioOnInteraction(): void {
  // Unlock audio context on first interaction
  const unlockAudio = () => {
    audioService.unlock();
    // Remove listeners after first interaction
    document.removeEventListener("click", unlockAudio);
    document.removeEventListener("keydown", unlockAudio);
  };

  document.addEventListener("click", unlockAudio, { once: true });
  document.addEventListener("keydown", unlockAudio, { once: true });
}
