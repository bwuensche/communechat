// Visual effects index (F028)

export * from "./particleSystem";
export { fireworksEffect } from "./fireworks";
export { heartsEffect } from "./hearts";
export { thumbsUpEffect } from "./thumbsUp";
export { confettiEffect } from "./confetti";
export { sparklesEffect } from "./sparkles";
export { spaghettiMonsterEffect } from "./spaghettiMonster";
export { whaleAndPetuniasEffect } from "./whaleAndPetunias";
export { timeToPauseEffect } from "./timeToPause";
export { spartaEffect } from "./sparta";
export { neversleepsEffect } from "./neversleeps";

import type { EffectDefinition } from "./particleSystem";
import type { VisualEffectType } from "@commune/types";
import { fireworksEffect } from "./fireworks";
import { heartsEffect } from "./hearts";
import { thumbsUpEffect } from "./thumbsUp";
import { confettiEffect } from "./confetti";
import { sparklesEffect } from "./sparkles";
import { spaghettiMonsterEffect } from "./spaghettiMonster";
import { whaleAndPetuniasEffect } from "./whaleAndPetunias";
import { timeToPauseEffect } from "./timeToPause";
import { spartaEffect } from "./sparta";
import { neversleepsEffect } from "./neversleeps";

/**
 * Map of effect type to effect definition
 */
export const effectDefinitions: Record<VisualEffectType, EffectDefinition> = {
  fireworks: fireworksEffect,
  hearts: heartsEffect,
  thumbsUp: thumbsUpEffect,
  confetti: confettiEffect,
  sparkles: sparklesEffect,
  spaghettiMonster: spaghettiMonsterEffect,
  whaleAndPetunias: whaleAndPetuniasEffect,
  timeToPause: timeToPauseEffect,
  sparta: spartaEffect,
  neversleeps: neversleepsEffect,
};

/**
 * Get effect definition by type
 */
export function getEffectDefinition(type: VisualEffectType): EffectDefinition {
  return effectDefinitions[type];
}
