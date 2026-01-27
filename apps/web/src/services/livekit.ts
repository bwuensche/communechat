// LiveKit service for voice rooms (F006)

import {
  Room,
  RoomEvent,
  Track,
  RemoteParticipant,
  RemoteTrackPublication,
  LocalParticipant,
  LocalAudioTrack,
  Participant,
  ParticipantEvent,
  RoomOptions,
  AudioCaptureOptions,
  ScreenShareCaptureOptions,
} from "livekit-client";
import { ScreenShareQuality } from "../stores/voice";
import { useSettingsStore } from "../stores/settings";

// Speaking debounce configuration
const SPEAKING_STOP_DEBOUNCE_MS = 150;

// Noise gate hysteresis to prevent rapid toggling
const NOISE_GATE_ON_THRESHOLD_OFFSET = 0.02; // Slightly higher threshold to unmute
const NOISE_GATE_OFF_THRESHOLD_OFFSET = 0; // No offset to mute

/**
 * Map voice sensitivity (0-100) to audio level threshold (0.3-0.05)
 * Higher sensitivity = lower threshold = quieter sounds trigger speaking
 */
function sensitivityToThreshold(sensitivity: number): number {
  // sensitivity 0 -> threshold 0.3 (least sensitive)
  // sensitivity 100 -> threshold 0.05 (most sensitive)
  const minThreshold = 0.05;
  const maxThreshold = 0.3;
  return maxThreshold - (sensitivity / 100) * (maxThreshold - minThreshold);
}

export interface LiveKitEventHandlers {
  onSpeakingChanged?: (participantId: string, speaking: boolean) => void;
  onParticipantConnected?: (participantId: string) => void;
  onParticipantDisconnected?: (participantId: string) => void;
  onTrackSubscribed?: (track: Track, participantId: string) => void;
  onTrackUnsubscribed?: (track: Track, participantId: string) => void;
  onError?: (error: Error) => void;
}

/**
 * LiveKit service for managing voice room connections
 */
class LiveKitService {
  private room: Room | null = null;
  private eventHandlers: LiveKitEventHandlers = {};
  private screenShareVideoElement: HTMLVideoElement | null = null;

  // Speaking indicator state tracking
  private speakingState: Map<string, boolean> = new Map();
  private speakingDebounceTimers: Map<string, ReturnType<typeof setTimeout>> =
    new Map();

  // Noise gate state
  private noiseGateActive = false;
  private audioLevelCheckInterval: ReturnType<typeof setInterval> | null = null;

  /**
   * Connect to a LiveKit room
   */
  async connect(
    url: string,
    token: string,
    handlers?: LiveKitEventHandlers,
  ): Promise<void> {
    if (this.room) {
      console.warn("Already connected to a room. Disconnect first.");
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

      // Start noise gate monitoring for local participant
      this.startNoiseGateMonitoring();

      console.log("Connected to LiveKit room:", this.room.name);
    } catch (error) {
      console.error("Failed to connect to LiveKit room:", error);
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
      // Stop noise gate monitoring
      this.stopNoiseGateMonitoring();

      // Clear speaking state and timers
      this.clearSpeakingState();

      // Cleanup event listeners
      this.removeRoomEventListeners();

      // Disconnect from room
      await this.room.disconnect();
      console.log("Disconnected from LiveKit room");
    } catch (error) {
      console.error("Error disconnecting from room:", error);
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
      console.warn("Not connected to a room");
      return;
    }

    try {
      await this.room.localParticipant.setMicrophoneEnabled(enabled);
    } catch (error) {
      console.error("Failed to set microphone state:", error);
      throw error;
    }
  }

  /**
   * Enable screen sharing
   */
  async setScreenShareEnabled(
    enabled: boolean,
    options?: { quality?: ScreenShareQuality },
  ): Promise<void> {
    if (!this.room) {
      console.warn("Not connected to a room");
      return;
    }

    try {
      if (enabled) {
        // Get default quality from user settings if not specified
        const { settings } = useSettingsStore.getState();
        const quality =
          options?.quality || settings.voice.defaultScreenShareQuality;

        // Map quality to video constraints
        const videoConstraints = this.getScreenShareConstraints(quality);

        const screenShareOptions: ScreenShareCaptureOptions = {
          audio: true, // Include system audio if available
          video: true,
          resolution: {
            width: (videoConstraints.width as { ideal: number })?.ideal ?? 1920,
            height:
              (videoConstraints.height as { ideal: number })?.ideal ?? 1080,
            frameRate:
              (videoConstraints.frameRate as { ideal: number })?.ideal ?? 30,
          },
        };

        await this.room.localParticipant.setScreenShareEnabled(
          true,
          screenShareOptions,
        );
      } else {
        await this.room.localParticipant.setScreenShareEnabled(false);
      }
    } catch (error) {
      console.error("Failed to set screen share state:", error);
      throw error;
    }
  }

  /**
   * Attach a screen share track to a video element
   */
  attachScreenShareTrack(
    element: HTMLVideoElement,
    _participantId: string,
  ): void {
    if (!this.room) {
      console.warn("Not connected to a room");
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
      const screenTrackPublication = participant.getTrackPublication(
        Track.Source.ScreenShare,
      );
      if (screenTrackPublication?.track) {
        screenTrackPublication.track.attach(element);
        console.log("Attached screen share track from:", participant.identity);
        return;
      }
    }

    console.log(
      "Screen share track not available yet, will auto-attach when subscribed",
    );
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
      const screenTrackPublication = participant.getTrackPublication(
        Track.Source.ScreenShare,
      );
      if (screenTrackPublication?.track) {
        screenTrackPublication.track.detach(element);
        console.log("Detached screen share track from:", participant.identity);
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
    return this.room !== null && this.room.state === "connected";
  }

  // Private methods

  private setupRoomEventListeners(): void {
    if (!this.room) return;

    // Participant connected
    this.room.on(
      RoomEvent.ParticipantConnected,
      this.handleParticipantConnected,
    );

    // Participant disconnected
    this.room.on(
      RoomEvent.ParticipantDisconnected,
      this.handleParticipantDisconnected,
    );

    // Track subscribed
    this.room.on(RoomEvent.TrackSubscribed, this.handleTrackSubscribed);

    // Track unsubscribed
    this.room.on(RoomEvent.TrackUnsubscribed, this.handleTrackUnsubscribed);

    // Connection state changed
    this.room.on(RoomEvent.Disconnected, this.handleDisconnected);
  }

  private removeRoomEventListeners(): void {
    if (!this.room) return;

    this.room.off(
      RoomEvent.ParticipantConnected,
      this.handleParticipantConnected,
    );
    this.room.off(
      RoomEvent.ParticipantDisconnected,
      this.handleParticipantDisconnected,
    );
    this.room.off(RoomEvent.TrackSubscribed, this.handleTrackSubscribed);
    this.room.off(RoomEvent.TrackUnsubscribed, this.handleTrackUnsubscribed);
    this.room.off(RoomEvent.Disconnected, this.handleDisconnected);
  }

  private handleParticipantConnected = (
    participant: RemoteParticipant,
  ): void => {
    console.log("Participant connected:", participant.identity);

    // Setup speaking detection for this participant
    this.setupSpeakingListener(participant);

    if (this.eventHandlers.onParticipantConnected) {
      this.eventHandlers.onParticipantConnected(participant.identity);
    }
  };

  private setupSpeakingListener(participant: Participant): void {
    // Get voice sensitivity setting and calculate threshold
    const { settings } = useSettingsStore.getState();
    const threshold = sensitivityToThreshold(settings.voice.voiceSensitivity);
    const isLocalParticipant = this.room?.localParticipant === participant;

    participant.on(ParticipantEvent.IsSpeakingChanged, (speaking: boolean) => {
      const participantId = participant.identity;

      // Check audio level against threshold to filter out echo/noise
      const audioLevel = participant.audioLevel ?? 0;

      // Skip filtering for local participant when noise gate handles silence detection
      // The noise gate already controls when audio is transmitted
      const currentSettings = useSettingsStore.getState().settings;
      const shouldFilterByLevel =
        !isLocalParticipant || !currentSettings.voice.noiseGateEnabled;

      // Only trigger speaking if audio level exceeds threshold (for remote participants
      // or when noise gate is disabled)
      if (speaking && shouldFilterByLevel && audioLevel < threshold) {
        return; // Ignore - audio level too low, likely echo
      }

      // Get current speaking state
      const currentlySpeaking = this.speakingState.get(participantId) ?? false;

      if (speaking) {
        // Clear any pending stop debounce timer
        const existingTimer = this.speakingDebounceTimers.get(participantId);
        if (existingTimer) {
          clearTimeout(existingTimer);
          this.speakingDebounceTimers.delete(participantId);
        }

        // Only emit if state is changing
        if (!currentlySpeaking) {
          this.speakingState.set(participantId, true);
          if (this.eventHandlers.onSpeakingChanged) {
            this.eventHandlers.onSpeakingChanged(participantId, true);
          }
        }
      } else {
        // Debounce stop speaking to prevent rapid toggling
        if (
          currentlySpeaking &&
          !this.speakingDebounceTimers.has(participantId)
        ) {
          const timer = setTimeout(() => {
            this.speakingState.set(participantId, false);
            this.speakingDebounceTimers.delete(participantId);
            if (this.eventHandlers.onSpeakingChanged) {
              this.eventHandlers.onSpeakingChanged(participantId, false);
            }
          }, SPEAKING_STOP_DEBOUNCE_MS);
          this.speakingDebounceTimers.set(participantId, timer);
        }
      }
    });
  }

  /**
   * Clear speaking state and debounce timers
   */
  private clearSpeakingState(): void {
    // Clear all debounce timers
    for (const timer of this.speakingDebounceTimers.values()) {
      clearTimeout(timer);
    }
    this.speakingDebounceTimers.clear();
    this.speakingState.clear();
  }

  private handleParticipantDisconnected = (
    participant: RemoteParticipant,
  ): void => {
    console.log("Participant disconnected:", participant.identity);

    if (this.eventHandlers.onParticipantDisconnected) {
      this.eventHandlers.onParticipantDisconnected(participant.identity);
    }
  };

  private handleTrackSubscribed = (
    track: Track,
    publication: RemoteTrackPublication,
    participant: RemoteParticipant,
  ): void => {
    console.log(
      `[Voice] Track subscribed: {kind: ${track.kind}, source: ${track.source}, participantId: ${participant.identity}, timestamp: ${Date.now()}}`,
    );

    // Auto-attach audio tracks to the DOM for playback
    if (track.kind === Track.Kind.Audio) {
      const audioElement = track.attach();
      document.body.appendChild(audioElement);
      console.log("Auto-attached audio track from:", participant.identity);

      // Apply stored volume preference for this participant
      // Import dynamically to avoid circular dependency
      import("../stores/voice").then(({ useVoiceStore }) => {
        const { getMemberVolume, isLocallyMuted } = useVoiceStore.getState();
        const volume = getMemberVolume(participant.identity);
        const isMuted = isLocallyMuted(participant.identity);

        if (isMuted) {
          participant.setVolume(0);
        } else if (volume !== 100) {
          participant.setVolume(volume / 100);
        }
      });
    }

    // If it's a screen share track, attach to the screen share video element if available
    if (
      track.source === Track.Source.ScreenShare &&
      this.screenShareVideoElement
    ) {
      track.attach(this.screenShareVideoElement);
      console.log(
        "Auto-attached screen share track from:",
        participant.identity,
      );
    }

    if (this.eventHandlers.onTrackSubscribed) {
      this.eventHandlers.onTrackSubscribed(track, participant.identity);
    }
  };

  private handleTrackUnsubscribed = (
    track: Track,
    publication: RemoteTrackPublication,
    participant: RemoteParticipant,
  ): void => {
    console.log(
      `[Voice] Track unsubscribed: {kind: ${track.kind}, source: ${track.source}, participantId: ${participant.identity}, timestamp: ${Date.now()}}`,
    );

    if (this.eventHandlers.onTrackUnsubscribed) {
      this.eventHandlers.onTrackUnsubscribed(track, participant.identity);
    }
  };

  private handleDisconnected = (): void => {
    console.log("Disconnected from LiveKit room");

    if (this.eventHandlers.onError) {
      this.eventHandlers.onError(new Error("Disconnected from room"));
    }
  };

  /**
   * Set the volume for a remote participant (0-100)
   */
  setParticipantVolume(participantId: string, volume: number): void {
    if (!this.room) {
      return;
    }

    const normalizedVolume = Math.max(0, Math.min(100, volume)) / 100;

    // Find the participant by identity
    const participant = this.room.remoteParticipants.get(participantId);
    if (participant) {
      participant.setVolume(normalizedVolume);
      console.log(`Set volume for ${participantId} to ${volume}%`);
    }
  }

  /**
   * Start monitoring audio levels for noise gate
   */
  private startNoiseGateMonitoring(): void {
    if (!this.room || this.audioLevelCheckInterval) {
      return;
    }

    // Check audio level every 50ms for responsive noise gate
    this.audioLevelCheckInterval = setInterval(() => {
      if (!this.room) {
        this.stopNoiseGateMonitoring();
        return;
      }

      const { settings } = useSettingsStore.getState();

      const localParticipant = this.room.localParticipant;

      // Skip if noise gate is disabled
      if (!settings.voice.noiseGateEnabled) {
        // Ensure mic is not gated when disabled - resume upstream if it was paused
        if (this.noiseGateActive) {
          this.noiseGateActive = false;
          const micPublication = localParticipant.getTrackPublication(
            Track.Source.Microphone,
          );
          if (micPublication?.track) {
            const audioTrack = micPublication.track as LocalAudioTrack;
            audioTrack.resumeUpstream().catch(() => {});
          }
        }
        return;
      }
      const audioLevel = localParticipant.audioLevel ?? 0;
      const baseThreshold = sensitivityToThreshold(
        settings.voice.voiceSensitivity,
      );

      // Apply hysteresis to prevent rapid toggling
      const onThreshold = baseThreshold + NOISE_GATE_ON_THRESHOLD_OFFSET;
      const offThreshold = baseThreshold + NOISE_GATE_OFF_THRESHOLD_OFFSET;

      const micPublication = localParticipant.getTrackPublication(
        Track.Source.Microphone,
      );
      if (!micPublication?.track) {
        return;
      }

      if (this.noiseGateActive) {
        // Currently gated, check if we should resume upstream
        if (audioLevel > onThreshold) {
          this.noiseGateActive = false;
          const audioTrack = micPublication.track as LocalAudioTrack;
          audioTrack.resumeUpstream().catch((err) => {
            console.error("Failed to resume upstream:", err);
          });
        }
      } else {
        // Currently not gated, check if we should pause upstream
        if (audioLevel < offThreshold) {
          this.noiseGateActive = true;
          const audioTrack = micPublication.track as LocalAudioTrack;
          audioTrack.pauseUpstream().catch((err) => {
            console.error("Failed to pause upstream:", err);
          });
        }
      }
    }, 50);
  }

  /**
   * Stop noise gate monitoring
   */
  private stopNoiseGateMonitoring(): void {
    if (this.audioLevelCheckInterval) {
      clearInterval(this.audioLevelCheckInterval);
      this.audioLevelCheckInterval = null;
    }
    this.noiseGateActive = false;
  }

  private getScreenShareConstraints(
    quality: ScreenShareQuality,
  ): MediaTrackConstraints {
    switch (quality) {
      case "720p30":
        return {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30 },
        };
      case "1080p30":
        return {
          width: { ideal: 1920 },
          height: { ideal: 1080 },
          frameRate: { ideal: 30 },
        };
      case "1080p60":
        return {
          width: { ideal: 1920 },
          height: { ideal: 1080 },
          frameRate: { ideal: 60 },
        };
      case "1440p30":
        return {
          width: { ideal: 2560 },
          height: { ideal: 1440 },
          frameRate: { ideal: 30 },
        };
      case "1440p60":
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
