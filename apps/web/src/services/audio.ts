// Audio service for notification sounds (F018)

import { SoundEvent, SOUND_FILES } from "@commune/types";

export interface AudioServiceOptions {
  onError?: (error: Error, sound: SoundEvent) => void;
  onPlaybackStart?: (sound: SoundEvent) => void;
  onPlaybackEnd?: (sound: SoundEvent) => void;
}

/**
 * Audio service for managing notification sound playback
 *
 * Features:
 * - HTML5 Audio pool for concurrent playback
 * - Preloading for instant playback
 * - Volume control
 * - Rate limiting to prevent sound spam
 * - Browser autoplay policy handling
 */
class AudioService {
  private audioPool: HTMLAudioElement[] = [];
  private poolSize = 5;
  private preloadedSounds: Map<SoundEvent, HTMLAudioElement> = new Map();
  private lastPlayedTime: Map<string, number> = new Map();
  private rateLimitMs = 500; // Min time between sounds of same category
  private audioContextUnlocked = false;
  private options: AudioServiceOptions = {};

  // Sound categories for rate limiting
  private soundCategories: Record<SoundEvent, string> = {
    "message:sent": "messages",
    "message:received": "messages",
    "mention:received": "messages",
    "dm:received": "messages",
    "voice:join": "voice",
    "voice:leave": "voice",
    "voice:connected": "voice",
    "reaction:received": "interactions",
    "thread:reply": "interactions",
    "upload:complete": "interactions",
    error: "system",
  };

  constructor() {
    // Initialize audio pool
    this.initPool();
  }

  /**
   * Set event handlers
   */
  setOptions(options: AudioServiceOptions): void {
    this.options = options;
  }

  /**
   * Initialize the audio pool
   */
  private initPool(): void {
    for (let i = 0; i < this.poolSize; i++) {
      const audio = new Audio();
      audio.preload = "auto";
      this.audioPool.push(audio);
    }
  }

  /**
   * Get the path for a sound file
   */
  private getSoundPath(sound: SoundEvent): string {
    return `/sounds/${SOUND_FILES[sound]}`;
  }

  /**
   * Get an available audio element from the pool
   */
  private getAvailableAudio(): HTMLAudioElement | null {
    // Find an audio element that's not playing
    for (const audio of this.audioPool) {
      if (audio.paused || audio.ended) {
        return audio;
      }
    }
    // All busy - return the first one (oldest playing)
    return this.audioPool[0] || null;
  }

  /**
   * Preload sounds for instant playback
   */
  async preload(sounds: SoundEvent[]): Promise<void> {
    const promises = sounds.map(async (sound) => {
      if (this.preloadedSounds.has(sound)) return;

      try {
        const audio = new Audio(this.getSoundPath(sound));
        audio.preload = "auto";

        await new Promise<void>((resolve, reject) => {
          audio.addEventListener("canplaythrough", () => resolve(), {
            once: true,
          });
          audio.addEventListener(
            "error",
            () => reject(new Error(`Failed to load: ${sound}`)),
            { once: true },
          );
          audio.load();
        });

        this.preloadedSounds.set(sound, audio);
      } catch (error) {
        console.warn(`Failed to preload sound: ${sound}`, error);
      }
    });

    await Promise.allSettled(promises);
  }

  /**
   * Check if rate limit allows playing this sound
   */
  private canPlay(sound: SoundEvent): boolean {
    const category = this.soundCategories[sound];
    const now = Date.now();
    const lastPlayed = this.lastPlayedTime.get(category) || 0;

    if (now - lastPlayed < this.rateLimitMs) {
      return false;
    }

    this.lastPlayedTime.set(category, now);
    return true;
  }

  /**
   * Play a sound with the specified volume (0-1 range)
   */
  async play(sound: SoundEvent, volume: number): Promise<void> {
    // Check rate limit
    if (!this.canPlay(sound)) {
      return;
    }

    try {
      // Try to use preloaded sound first
      let audio: HTMLAudioElement;

      if (this.preloadedSounds.has(sound)) {
        // Clone the preloaded audio for concurrent playback
        audio = this.preloadedSounds
          .get(sound)!
          .cloneNode(true) as HTMLAudioElement;
      } else {
        // Fall back to pool
        const pooledAudio = this.getAvailableAudio();
        if (!pooledAudio) {
          console.warn("No audio elements available");
          return;
        }
        audio = pooledAudio;
        audio.src = this.getSoundPath(sound);
      }

      // Set volume and play
      audio.volume = Math.max(0, Math.min(1, volume));
      audio.currentTime = 0;

      this.options.onPlaybackStart?.(sound);

      await audio.play();

      // Handle playback end
      audio.addEventListener(
        "ended",
        () => {
          this.options.onPlaybackEnd?.(sound);
        },
        { once: true },
      );
    } catch (error) {
      if (error instanceof Error) {
        // NotAllowedError means autoplay was blocked
        if (error.name === "NotAllowedError") {
          console.debug("Audio playback blocked by browser policy");
          this.audioContextUnlocked = false;
        } else {
          this.options.onError?.(error, sound);
        }
      }
    }
  }

  /**
   * Play a sound immediately (for preview), bypassing rate limit
   */
  async playPreview(sound: SoundEvent, volume: number): Promise<void> {
    try {
      const audio = new Audio(this.getSoundPath(sound));
      audio.volume = Math.max(0, Math.min(1, volume));
      await audio.play();
    } catch (error) {
      if (error instanceof Error) {
        this.options.onError?.(error, sound);
      }
    }
  }

  /**
   * Stop all currently playing sounds
   */
  stopAll(): void {
    for (const audio of this.audioPool) {
      audio.pause();
      audio.currentTime = 0;
    }
  }

  /**
   * Play a soundboard sound from URL (F027)
   * Bypasses rate limiting since soundboard has its own controls
   */
  async playSoundboardSound(url: string, volume: number): Promise<void> {
    try {
      const audio = new Audio(url);
      audio.volume = Math.max(0, Math.min(1, volume));
      await audio.play();

      // Return a promise that resolves when playback ends
      return new Promise((resolve) => {
        audio.addEventListener("ended", () => resolve(), { once: true });
        audio.addEventListener("error", () => resolve(), { once: true });
      });
    } catch (error) {
      if (error instanceof Error) {
        if (error.name === "NotAllowedError") {
          console.debug("Audio playback blocked by browser policy");
          this.audioContextUnlocked = false;
        } else {
          console.error("Soundboard playback error:", error);
        }
      }
    }
  }

  /**
   * Check if browser supports audio playback
   */
  isSupported(): boolean {
    return typeof Audio !== "undefined";
  }

  /**
   * Check if audio context has been unlocked
   */
  isUnlocked(): boolean {
    return this.audioContextUnlocked;
  }

  /**
   * Unlock audio context (call on user interaction)
   *
   * Browsers require user interaction before allowing audio playback.
   * Call this method on the first click/keypress event.
   */
  async unlock(): Promise<void> {
    if (this.audioContextUnlocked) return;

    try {
      // Create and play a silent audio to unlock the context
      const audio = new Audio();
      audio.volume = 0;

      // Create a short silent audio using a data URL
      audio.src =
        "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=";

      await audio.play();
      audio.pause();

      this.audioContextUnlocked = true;
      console.debug("Audio context unlocked");
    } catch (error) {
      console.debug("Failed to unlock audio context:", error);
    }
  }

  /**
   * Clean up resources
   */
  destroy(): void {
    this.stopAll();
    this.preloadedSounds.clear();
    this.audioPool = [];
    this.lastPlayedTime.clear();
  }
}

// Export singleton instance
export const audioService = new AudioService();
