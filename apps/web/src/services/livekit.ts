// LiveKit service for voice rooms (F006)

import {
  Room,
  RoomEvent,
  Track,
  RemoteParticipant,
  RemoteTrackPublication,
  Participant,
  ParticipantEvent,
  RoomOptions,
  AudioCaptureOptions,
  ScreenShareCaptureOptions,
} from 'livekit-client';
import { ScreenShareQuality } from '../stores/voice';
import { useSettingsStore } from '../stores/settings';

export interface LiveKitEventHandlers {
  onSpeakingChanged?: (participantId: string, speaking: boolean) => void;
  onParticipantConnected?: (participantId: string) => void;
  onParticipantDisconnected?: (participantId: string) => void;
  onTrackSubscribed?: (track: Track, participantId: string) => void;
  onError?: (error: Error) => void;
}

/**
 * LiveKit service for managing voice room connections
 */
class LiveKitService {
  private room: Room | null = null;
  private eventHandlers: LiveKitEventHandlers = {};
  private screenShareVideoElement: HTMLVideoElement | null = null;

  /**
   * Connect to a LiveKit room
   */
  async connect(url: string, token: string, handlers?: LiveKitEventHandlers): Promise<void> {
    if (this.room) {
      console.warn('Already connected to a room. Disconnect first.');
      return;
    }

    this.eventHandlers = handlers || {};

    // Get user settings for audio processing
    const { settings } = useSettingsStore.getState();
    const { devices, voice } = settings;

    // Build audio capture options from user settings
    const audioCaptureOptions: AudioCaptureOptions = {
      autoGainControl: voice.autoGainControl,
      echoCancellation: voice.echoCancellation,
      noiseSuppression: voice.noiseSuppression,
    };

    // Add device ID if user selected a specific microphone
    if (devices.audioInput) {
      audioCaptureOptions.deviceId = devices.audioInput;
    }

    const roomOptions: RoomOptions = {
      // Automatically manage subscriptions for best performance
      adaptiveStream: true,
      dynacast: true,
      // Audio settings from user preferences
      audioCaptureDefaults: audioCaptureOptions,
    };

    this.room = new Room(roomOptions);

    // Setup event listeners
    this.setupRoomEventListeners();

    try {
      // Connect to the room
      await this.room.connect(url, token);

      // Enable microphone by default (will respect initial mute state from store)
      await this.room.localParticipant.setMicrophoneEnabled(true);

      // Set up speaking detection for local participant
      this.setupSpeakingListener(this.room.localParticipant);

      // Set up speaking detection for existing remote participants
      for (const participant of this.room.remoteParticipants.values()) {
        this.setupSpeakingListener(participant);
      }

      console.log('Connected to LiveKit room:', this.room.name);
    } catch (error) {
      console.error('Failed to connect to LiveKit room:', error);
      this.room = null;
      if (this.eventHandlers.onError) {
        this.eventHandlers.onError(error as Error);
      }
      throw error;
    }
  }

  /**
   * Disconnect from the current room
   */
  async disconnect(): Promise<void> {
    if (!this.room) {
      return;
    }

    try {
      // Cleanup event listeners
      this.removeRoomEventListeners();

      // Disconnect from room
      await this.room.disconnect();
      console.log('Disconnected from LiveKit room');
    } catch (error) {
      console.error('Error disconnecting from room:', error);
    } finally {
      this.room = null;
      this.eventHandlers = {};
      this.screenShareVideoElement = null;
    }
  }

  /**
   * Enable or disable the microphone
   */
  async setMicrophoneEnabled(enabled: boolean): Promise<void> {
    if (!this.room) {
      console.warn('Not connected to a room');
      return;
    }

    try {
      await this.room.localParticipant.setMicrophoneEnabled(enabled);
    } catch (error) {
      console.error('Failed to set microphone state:', error);
      throw error;
    }
  }

  /**
   * Enable screen sharing
   */
  async setScreenShareEnabled(
    enabled: boolean,
    options?: { quality?: ScreenShareQuality }
  ): Promise<void> {
    if (!this.room) {
      console.warn('Not connected to a room');
      return;
    }

    try {
      if (enabled) {
        // Get default quality from user settings if not specified
        const { settings } = useSettingsStore.getState();
        const quality = options?.quality || settings.voice.defaultScreenShareQuality;

        // Map quality to video constraints
        const videoConstraints = this.getScreenShareConstraints(quality);

        const screenShareOptions: ScreenShareCaptureOptions = {
          audio: true, // Include system audio if available
          video: true,
          resolution: {
            width: (videoConstraints.width as { ideal: number })?.ideal ?? 1920,
            height: (videoConstraints.height as { ideal: number })?.ideal ?? 1080,
            frameRate: (videoConstraints.frameRate as { ideal: number })?.ideal ?? 30,
          },
        };

        await this.room.localParticipant.setScreenShareEnabled(true, screenShareOptions);
      } else {
        await this.room.localParticipant.setScreenShareEnabled(false);
      }
    } catch (error) {
      console.error('Failed to set screen share state:', error);
      throw error;
    }
  }

  /**
   * Attach a screen share track to a video element
   */
  attachScreenShareTrack(element: HTMLVideoElement, _participantId: string): void {
    if (!this.room) {
      console.warn('Not connected to a room');
      return;
    }

    // Store the video element for auto-attach when track arrives
    this.screenShareVideoElement = element;

    // Iterate through all participants to find screen share track
    // (more robust than relying on participantId matching exactly)
    const allParticipants = [
      this.room.localParticipant,
      ...Array.from(this.room.remoteParticipants.values()),
    ];

    for (const participant of allParticipants) {
      const screenTrackPublication = participant.getTrackPublication(Track.Source.ScreenShare);
      if (screenTrackPublication?.track) {
        screenTrackPublication.track.attach(element);
        console.log('Attached screen share track from:', participant.identity);
        return;
      }
    }

    console.log('Screen share track not available yet, will auto-attach when subscribed');
  }

  /**
   * Detach the current screen share track from a video element
   */
  detachScreenShareTrack(element: HTMLVideoElement): void {
    if (!this.room) {
      return;
    }

    // Try to find and detach any screen share tracks
    const allParticipants = [
      this.room.localParticipant,
      ...Array.from(this.room.remoteParticipants.values()),
    ];

    for (const participant of allParticipants) {
      const screenTrackPublication = participant.getTrackPublication(Track.Source.ScreenShare);
      if (screenTrackPublication?.track) {
        screenTrackPublication.track.detach(element);
        console.log('Detached screen share track from:', participant.identity);
      }
    }

    this.screenShareVideoElement = null;
  }

  /**
   * Get the current room instance
   */
  getRoom(): Room | null {
    return this.room;
  }

  /**
   * Check if currently connected
   */
  isConnected(): boolean {
    return this.room !== null && this.room.state === 'connected';
  }

  // Private methods

  private setupRoomEventListeners(): void {
    if (!this.room) return;

    // Participant connected
    this.room.on(RoomEvent.ParticipantConnected, this.handleParticipantConnected);

    // Participant disconnected
    this.room.on(RoomEvent.ParticipantDisconnected, this.handleParticipantDisconnected);

    // Track subscribed
    this.room.on(RoomEvent.TrackSubscribed, this.handleTrackSubscribed);

    // Connection state changed
    this.room.on(RoomEvent.Disconnected, this.handleDisconnected);
  }

  private removeRoomEventListeners(): void {
    if (!this.room) return;

    this.room.off(RoomEvent.ParticipantConnected, this.handleParticipantConnected);
    this.room.off(RoomEvent.ParticipantDisconnected, this.handleParticipantDisconnected);
    this.room.off(RoomEvent.TrackSubscribed, this.handleTrackSubscribed);
    this.room.off(RoomEvent.Disconnected, this.handleDisconnected);
  }

  private handleParticipantConnected = (participant: RemoteParticipant): void => {
    console.log('Participant connected:', participant.identity);

    // Setup speaking detection for this participant
    this.setupSpeakingListener(participant);

    if (this.eventHandlers.onParticipantConnected) {
      this.eventHandlers.onParticipantConnected(participant.identity);
    }
  };

  private setupSpeakingListener(participant: Participant): void {
    participant.on(ParticipantEvent.IsSpeakingChanged, (speaking: boolean) => {
      if (this.eventHandlers.onSpeakingChanged) {
        this.eventHandlers.onSpeakingChanged(participant.identity, speaking);
      }
    });
  }

  private handleParticipantDisconnected = (participant: RemoteParticipant): void => {
    console.log('Participant disconnected:', participant.identity);

    if (this.eventHandlers.onParticipantDisconnected) {
      this.eventHandlers.onParticipantDisconnected(participant.identity);
    }
  };

  private handleTrackSubscribed = (
    track: Track,
    publication: RemoteTrackPublication,
    participant: RemoteParticipant
  ): void => {
    console.log('Track subscribed:', track.kind, 'from', participant.identity);

    // Auto-attach audio tracks to the DOM for playback
    if (track.kind === Track.Kind.Audio) {
      const audioElement = track.attach();
      document.body.appendChild(audioElement);
      console.log('Auto-attached audio track from:', participant.identity);
    }

    // If it's a screen share track, attach to the screen share video element if available
    if (track.source === Track.Source.ScreenShare && this.screenShareVideoElement) {
      track.attach(this.screenShareVideoElement);
      console.log('Auto-attached screen share track from:', participant.identity);
    }

    if (this.eventHandlers.onTrackSubscribed) {
      this.eventHandlers.onTrackSubscribed(track, participant.identity);
    }
  };

  private handleDisconnected = (): void => {
    console.log('Disconnected from LiveKit room');

    if (this.eventHandlers.onError) {
      this.eventHandlers.onError(new Error('Disconnected from room'));
    }
  };

  private getScreenShareConstraints(quality: ScreenShareQuality): MediaTrackConstraints {
    switch (quality) {
      case '720p30':
        return {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30 },
        };
      case '1080p30':
        return {
          width: { ideal: 1920 },
          height: { ideal: 1080 },
          frameRate: { ideal: 30 },
        };
      case '1080p60':
        return {
          width: { ideal: 1920 },
          height: { ideal: 1080 },
          frameRate: { ideal: 60 },
        };
      case '1440p30':
        return {
          width: { ideal: 2560 },
          height: { ideal: 1440 },
          frameRate: { ideal: 30 },
        };
      case '1440p60':
        return {
          width: { ideal: 2560 },
          height: { ideal: 1440 },
          frameRate: { ideal: 60 },
        };
      default:
        return {
          width: { ideal: 1920 },
          height: { ideal: 1080 },
          frameRate: { ideal: 30 },
        };
    }
  }
}

// Export a singleton instance
export const livekitService = new LiveKitService();
