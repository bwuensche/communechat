// Visual Effects types (F028)

/**
 * Available visual effect types
 */
export type VisualEffectType =
  | "fireworks"
  | "hearts"
  | "thumbsUp"
  | "confetti"
  | "spaghettiMonster"
  | "sparkles"
  | "whaleAndPetunias"
  | "timeToPause"
  | "sparta"
  | "neversleeps";

/**
 * Effect configuration
 */
export interface EffectConfig {
  type: VisualEffectType;
  label: string;
  emoji: string;
  duration: number; // milliseconds
  soundFile: string | null;
  particleCount: number;
}

/**
 * Built-in effect configurations
 */
export const EFFECT_CONFIGS: Record<VisualEffectType, EffectConfig> = {
  fireworks: {
    type: "fireworks",
    label: "Fireworks",
    emoji: "🎆",
    duration: 4000,
    soundFile: "effect-fireworks.wav",
    particleCount: 300,
  },
  hearts: {
    type: "hearts",
    label: "Hearts",
    emoji: "❤️",
    duration: 3000,
    soundFile: "effect-hearts.wav",
    particleCount: 40,
  },
  thumbsUp: {
    type: "thumbsUp",
    label: "Thumbs Up",
    emoji: "👍",
    duration: 3000,
    soundFile: "effect-thumbsup.wav",
    particleCount: 25,
  },
  confetti: {
    type: "confetti",
    label: "Confetti",
    emoji: "🎊",
    duration: 4000,
    soundFile: "effect-confetti.wav",
    particleCount: 200,
  },
  spaghettiMonster: {
    type: "spaghettiMonster",
    label: "Spaghetti Monster",
    emoji: "🍝",
    duration: 5000,
    soundFile: "effect-spaghetti.wav",
    particleCount: 50,
  },
  sparkles: {
    type: "sparkles",
    label: "Sparkles",
    emoji: "✨",
    duration: 3000,
    soundFile: "effect-sparkles.wav",
    particleCount: 120,
  },
  whaleAndPetunias: {
    type: "whaleAndPetunias",
    label: "Whale & Petunias",
    emoji: "🐋",
    duration: 5000,
    soundFile: "effect-whale.wav",
    particleCount: 60,
  },
  timeToPause: {
    type: "timeToPause",
    label: "Time to Pause",
    emoji: "⏸️",
    duration: 3000,
    soundFile: "effect-pause.wav",
    particleCount: 30,
  },
  sparta: {
    type: "sparta",
    label: "This is Sparta!",
    emoji: "⚔️",
    duration: 5000,
    soundFile: "effect-sparta.mp3",
    particleCount: 200,
  },
  neversleeps: {
    type: "neversleeps",
    label: "Never Sleeps",
    emoji: "💀",
    duration: 6000,
    soundFile: "effect-neversleeps.mp3",
    particleCount: 120,
  },
};

/**
 * All available effect types
 */
export const VISUAL_EFFECT_TYPES: VisualEffectType[] = [
  "fireworks",
  "hearts",
  "thumbsUp",
  "confetti",
  "spaghettiMonster",
  "sparkles",
  "whaleAndPetunias",
  "timeToPause",
  "sparta",
  "neversleeps",
];

/**
 * Active visual effect instance
 */
export interface VisualEffect {
  id: string;
  type: VisualEffectType;
  channelId: string;
  serverId: string;
  triggeredBy: {
    userId: string;
    username: string;
  };
  startedAt: number;
  duration: number;
}

/**
 * Visual effects rate limiting constants
 */
export const VISUAL_EFFECTS_LIMITS = {
  /** Minimum time between effects from same user (ms) */
  USER_COOLDOWN_MS: 5000,
  /** Maximum effects per minute per channel */
  CHANNEL_RATE_LIMIT: 10,
} as const;
