// LiveKit Webhook Types
// https://docs.livekit.io/server/webhooks/

/**
 * LiveKit webhook event types
 */
export type LiveKitEventType =
  | "room_started"
  | "room_finished"
  | "participant_joined"
  | "participant_left"
  | "track_published"
  | "track_unpublished"
  | "egress_started"
  | "egress_updated"
  | "egress_ended"
  | "ingress_started"
  | "ingress_ended";

/**
 * LiveKit room information
 */
export interface RoomInfo {
  sid: string;
  name: string; // This is the channelId we use
  emptyTimeout?: number;
  maxParticipants?: number;
  creationTime?: string;
  turnPassword?: string;
  metadata?: string;
  numParticipants?: number;
  numPublishers?: number;
  activeRecording?: boolean;
}

/**
 * LiveKit participant information
 */
export interface ParticipantInfo {
  sid: string;
  identity: string; // This is the userId we use
  name: string; // This is the username we use
  state?: "JOINING" | "JOINED" | "ACTIVE" | "DISCONNECTED";
  metadata?: string;
  joinedAt?: string;
  permission?: {
    canSubscribe?: boolean;
    canPublish?: boolean;
    canPublishData?: boolean;
    hidden?: boolean;
    recorder?: boolean;
  };
}

/**
 * LiveKit track information
 */
export interface TrackInfo {
  sid: string;
  type: "AUDIO" | "VIDEO" | "DATA";
  name: string;
  muted?: boolean;
  width?: number;
  height?: number;
  simulcast?: boolean;
  source?:
    | "UNKNOWN"
    | "CAMERA"
    | "MICROPHONE"
    | "SCREEN_SHARE"
    | "SCREEN_SHARE_AUDIO";
}

/**
 * LiveKit webhook event payload
 */
export interface LiveKitWebhookEvent {
  event: LiveKitEventType;
  room?: RoomInfo;
  participant?: ParticipantInfo;
  track?: TrackInfo;
  id?: string; // Unique event ID
  createdAt?: string; // Unix timestamp as string
}
