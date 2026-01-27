# Guide: Adding Visual Effects

Step-by-step instructions for adding new visual effects to Commune.

## Prerequisites

- Read the [F028 Visual Effects feature spec](../features/f028-visual-effects.md)
- Understand the particle system in `apps/web/src/components/VisualEffectsOverlay/effects/particleSystem.ts`
- Review an existing effect like `hearts.ts` or `sparkles.ts` for simpler effects

## Architecture Overview

Visual effects require changes across multiple layers:

```
┌─────────────────────────────────────────────────────────────────┐
│                         Frontend                                 │
├─────────────────────────────────────────────────────────────────┤
│  1. Effect Definition (particle animation)                       │
│  2. Effect Index (registration)                                  │
│  3. UI Components (emoji, label, menu)                           │
│  4. Sound File (optional)                                        │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                         Shared Types                             │
├─────────────────────────────────────────────────────────────────┤
│  5. VisualEffectType (type union)                                │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                         Gateway                                  │
├─────────────────────────────────────────────────────────────────┤
│  6. Zod Validation Schema (ws-validation.ts)                     │
│  7. Effect Duration Map (effect-handlers.ts)                     │
└─────────────────────────────────────────────────────────────────┘
```

**Critical**: Missing any step will cause the effect to silently fail. The WebSocket message will be rejected by server-side validation before reaching the handler.

## Step-by-Step Guide

### 1. Add Effect Type Definition

Edit `packages/types/src/effects/index.ts`:

```typescript
// Add to the VisualEffectType union
export type VisualEffectType =
  | "fireworks"
  | "hearts"
  // ... existing types
  | "myNewEffect"; // Add your effect here
```

### 2. Create Effect Animation File

Create `apps/web/src/components/VisualEffectsOverlay/effects/myNewEffect.ts`:

```typescript
import type { EffectDefinition, Particle } from "./particleSystem";
import { createParticle, random, randomInt } from "./particleSystem";

// Define custom particle data (optional)
interface MyParticle extends Particle {
  custom: {
    myCustomProp: number;
  };
}

export const myNewEffectEffect: EffectDefinition = {
  name: "myNewEffect",
  duration: 3000, // milliseconds

  init(canvas: HTMLCanvasElement): Particle[] {
    const particles: Particle[] = [];
    // Create initial particles
    // canvas.width and canvas.height give you the viewport size
    return particles;
  },

  update(
    particles: Particle[],
    deltaTime: number, // seconds since last frame
    elapsed: number, // milliseconds since effect started
  ): Particle[] {
    // Return only particles that should continue
    // Remove dead particles by not including them
    return particles.filter((p) => p.life > 0);
  },

  render(ctx: CanvasRenderingContext2D, particle: Particle): void {
    // Draw the particle
    // ctx.globalAlpha is already set based on particle.alpha * particle.life
  },

  // Optional: render background/overlay effects
  renderBackground?(
    ctx: CanvasRenderingContext2D,
    canvas: HTMLCanvasElement,
    elapsed: number,
  ): void {
    // Draw behind particles (gradients, etc.)
  },
};
```

### 3. Register Effect in Index

Edit `apps/web/src/components/VisualEffectsOverlay/effects/index.ts`:

```typescript
import { myNewEffectEffect } from "./myNewEffect";

// Add to EFFECT_DEFINITIONS
const EFFECT_DEFINITIONS: Record<VisualEffectType, EffectDefinition> = {
  // ... existing effects
  myNewEffect: myNewEffectEffect,
};
```

### 4. Add to Zod Validation Schema (CRITICAL)

Edit `apps/gateway/src/ws/ws-validation.ts`:

```typescript
export const effectTriggerSchema = z.object({
  type: z.literal("effect:trigger"),
  channelId: z.string().uuid(),
  effectType: z.enum([
    "fireworks",
    "hearts",
    // ... existing types
    "myNewEffect", // ADD HERE - without this, the effect will be silently rejected!
  ]),
});
```

### 5. Add Effect Duration

Edit `apps/gateway/src/ws/effect-handlers.ts`:

```typescript
const EFFECT_DURATIONS: Record<VisualEffectType, number> = {
  fireworks: 4000,
  hearts: 3000,
  // ... existing durations
  myNewEffect: 3000, // ADD HERE - must match duration in effect definition
};
```

### 6. Add UI Elements

#### Add Emoji Mapping

Edit `apps/web/src/components/VisualEffectsOverlay/VisualEffectsOverlay.tsx`:

```typescript
function getEffectEmoji(type: string): string {
  const emojis: Record<string, string> = {
    // ... existing emojis
    myNewEffect: "🌟", // Attribution toast emoji
  };
  return emojis[type] || "✨";
}

function getEffectLabel(type: string): string {
  const labels: Record<string, string> = {
    // ... existing labels
    myNewEffect: "My New Effect", // Attribution toast label
  };
  return labels[type] || type;
}
```

#### Add to Reduced Motion Display

In the same file, add emoji to the reduced motion render function:

```typescript
const emojis: Record<VisualEffectType, string> = {
  // ... existing emojis
  myNewEffect: "🌟",
};
```

#### Add Menu Button

Edit `apps/web/src/components/VisualEffectsPanel/VisualEffectsPanel.tsx`:

```typescript
const EFFECTS: Array<{
  type: VisualEffectType;
  label: string;
  emoji: string;
}> = [
  // ... existing effects
  { type: "myNewEffect", label: "My Effect", emoji: "🌟" },
];
```

### 7. Add Sound (Optional)

Create a sound file at `apps/web/public/sounds/effect-myNewEffect.wav`.

Then edit `apps/web/src/components/VisualEffectsOverlay/effects/index.ts` to add the sound mapping:

```typescript
const EFFECT_SOUNDS: Record<VisualEffectType, string> = {
  // ... existing sounds
  myNewEffect: "/sounds/effect-myNewEffect.wav",
};
```

Or reuse an existing sound if appropriate.

### 8. Update Feature Documentation

Edit `docs/features/f028-visual-effects.md`:

1. Add to the Effect Types table
2. Add the new file to the Files Created list
3. Update manual testing instructions if needed

## Particle System Reference

### Particle Properties

```typescript
interface Particle {
  x: number; // position
  y: number;
  vx: number; // velocity
  vy: number;
  life: number; // 0-1, decreases over time
  maxLife: number;
  size: number;
  color: string;
  rotation: number;
  rotationSpeed: number;
  alpha: number;
  custom?: Record<string, unknown>; // effect-specific data
}
```

### Utility Functions

```typescript
import {
  random, // random(min, max) - float between min and max
  randomInt, // randomInt(min, max) - integer between min and max (inclusive)
  randomPick, // randomPick(array) - random element from array
  lerp, // lerp(a, b, t) - linear interpolation
  easeOutCubic, // easeOutCubic(t) - smooth deceleration
  easeInOutCubic, // easeInOutCubic(t) - smooth acceleration/deceleration
  hslToHex, // hslToHex(h, s, l) - convert HSL to hex color
  createParticle, // createParticle(overrides) - create particle with defaults
  applyGravity, // applyGravity(particle, gravity, deltaTime)
  applyFriction, // applyFriction(particle, friction, deltaTime)
  updatePosition, // updatePosition(particle, deltaTime)
  updateLife, // updateLife(particle, deltaTime)
} from "./particleSystem";
```

### Common Patterns

**Fading particles:**

```typescript
particle.life -= deltaTime / particle.maxLife;
// globalAlpha is automatically set to particle.alpha * particle.life
```

**Gravity:**

```typescript
particle.vy += 400 * deltaTime; // 400 pixels/sec²
```

**Spawning over time:**

```typescript
if (elapsed < 2000 && elapsed % 100 < deltaTime * 1000) {
  particles.push(createParticle({ x: random(0, canvas.width) }));
}
```

**Entry/exit fade:**

```typescript
const fadeIn = Math.min(1, elapsed / 500); // Fade in over 500ms
const fadeOut = elapsed > duration - 500 ? (duration - elapsed) / 500 : 1;
particle.alpha = fadeIn * fadeOut;
```

## Troubleshooting

### Effect doesn't appear at all

1. Check browser console for WebSocket errors
2. **Most common cause**: Missing from Zod schema in `ws-validation.ts`
3. Check effect is registered in `effects/index.ts`
4. Verify TypeScript compilation succeeds

### Effect appears but no animation

1. Check `init()` returns particles
2. Check `update()` returns particles (not filtering them all out)
3. Check `render()` actually draws something
4. Verify canvas dimensions are correct

### Sound doesn't play

1. Check file exists in `public/sounds/`
2. Check sound mapping in `effects/index.ts`
3. Check user has sounds enabled in settings
4. Check browser autoplay policies (may need user interaction first)

## Checklist

Before considering your effect complete:

- [ ] Type added to `VisualEffectType` union in `packages/types`
- [ ] Effect file created in `effects/` folder
- [ ] Effect registered in `effects/index.ts`
- [ ] **Effect type added to Zod schema** (`ws-validation.ts`)
- [ ] Duration added to `EFFECT_DURATIONS` (`effect-handlers.ts`)
- [ ] Emoji added to `getEffectEmoji()` and `getEffectLabel()`
- [ ] Emoji added to reduced motion display
- [ ] Button added to `VisualEffectsPanel`
- [ ] Sound file added (if applicable)
- [ ] Feature doc updated
- [ ] `pnpm build` passes
- [ ] `pnpm lint` passes
- [ ] Manual testing in browser confirms effect works

## Related Documentation

- [F028 Visual Effects Feature Spec](../features/f028-visual-effects.md)
- [WebSocket Validation](../../apps/gateway/src/ws/ws-validation.ts)
- [Effect Handlers](../../apps/gateway/src/ws/effect-handlers.ts)
