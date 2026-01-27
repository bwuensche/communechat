# F028: Visual Effects

## Overview

Visual Effects allows users to send screen-wide particle animations that all members of a channel can see simultaneously. Effects include fireworks, hearts, thumbs up, confetti, sparkles, Flying Spaghetti Monster, Whale & Petunias, Time to Pause, This is Sparta, and Never Sleeps - adding a fun, interactive element to channel conversations.

## Status

**Status**: Implemented
**Priority**: Medium
**Complexity**: High

## User Stories

1. As a user, I want to send visual effects to celebrate with others in the channel
2. As a user, I want to see effects other users send in real-time
3. As a user, I want to control whether I see effects and hear their sounds
4. As a server admin, I want to control who can send visual effects

## Design Decisions

### Technical Approach

| Decision          | Choice                       | Rationale                                           |
| ----------------- | ---------------------------- | --------------------------------------------------- |
| Animation         | Canvas-based particle system | Full control over physics, no external dependencies |
| UI placement      | ChannelHeader button         | Follows soundboard pattern, easy access             |
| Panel style       | Right-side sliding panel     | Matches soundboard pattern for consistency          |
| Sound integration | Reuse AudioService           | Leverages existing audio infrastructure             |
| Rate limiting     | 5 seconds per user           | Prevents spam while allowing engagement             |

### Effect Types

| Effect            | Description                                                               | Duration | Sound                |
| ----------------- | ------------------------------------------------------------------------- | -------- | -------------------- |
| Fireworks         | Rockets with spark showers explode into massive colorful bursts (6 types) | 5s       | Launch whistle + pop |
| Hearts            | Floating hearts rise with gentle sway                                     | 3s       | Soft ascending chime |
| Thumbs Up         | Rising thumbs with wobble animation                                       | 3s       | Click/pop            |
| Confetti          | Colorful paper pieces falling with spin                                   | 4s       | Party horn fanfare   |
| Sparkles          | Twinkling stars across the screen                                         | 3s       | Twinkling chimes     |
| Spaghetti Monster | FSM with wiggling noodle tentacles                                        | 5s       | Silly wobble         |
| Whale & Petunias  | Falling whale and bowl of petunias (Hitchhiker's Guide tribute)           | 5s       | Whale call           |
| Time to Pause     | Gentle reminder to take a breath                                          | 3s       | Soft chime           |
| This is Sparta    | Epic kick with silhouettes, shockwave, falling victim, text explosion     | 5s       | Iconic quote         |
| Never Sleeps      | Horror effect with static, cracks, and emergence                          | 6s       | Movie quote          |

## Implementation

### Files Created

**Types**:

- `packages/types/src/effects/index.ts` - Effect type definitions

**Backend**:

- `apps/gateway/src/ws/effect-handlers.ts` - WebSocket handler
- `apps/gateway/src/ws/effect-handlers.test.ts` - Handler tests

**Frontend Store**:

- `apps/web/src/stores/visualEffects.ts` - Zustand store
- `apps/web/src/stores/visualEffects.test.ts` - Store tests

**Particle System**:

- `apps/web/src/components/VisualEffectsOverlay/effects/particleSystem.ts` - Base engine
- `apps/web/src/components/VisualEffectsOverlay/effects/fireworks.ts`
- `apps/web/src/components/VisualEffectsOverlay/effects/hearts.ts`
- `apps/web/src/components/VisualEffectsOverlay/effects/thumbsUp.ts`
- `apps/web/src/components/VisualEffectsOverlay/effects/confetti.ts`
- `apps/web/src/components/VisualEffectsOverlay/effects/sparkles.ts`
- `apps/web/src/components/VisualEffectsOverlay/effects/spaghettiMonster.ts`
- `apps/web/src/components/VisualEffectsOverlay/effects/whaleAndPetunias.ts`
- `apps/web/src/components/VisualEffectsOverlay/effects/timeToPause.ts`
- `apps/web/src/components/VisualEffectsOverlay/effects/sparta.ts`
- `apps/web/src/components/VisualEffectsOverlay/effects/neversleeps.ts`

**UI Components**:

- `apps/web/src/components/VisualEffectsOverlay/VisualEffectsOverlay.tsx`
- `apps/web/src/components/VisualEffectsPanel/VisualEffectsPanel.tsx`
- `apps/web/src/components/VisualEffectsPanel/EffectButton.tsx`

**Sounds**:

- `apps/web/public/sounds/effect-*.wav` (8 procedural sounds)

### Files Modified

- `packages/types/src/entities/index.ts` - Added `USE_VISUAL_EFFECTS` permission
- `packages/types/src/events/index.ts` - Added effect event types
- `apps/gateway/src/ws/websocket-handler.ts` - Registered effect handler
- `apps/gateway/src/ws/ws-validation.ts` - Added validation schema
- `apps/gateway/src/lib/permissions.ts` - Added permission check
- `apps/web/src/stores/roles.ts` - Added permission to frontend
- `apps/web/src/components/ChannelHeader/ChannelHeader.tsx` - Added effects button
- `apps/web/src/App.tsx` - Integrated panel and overlay
- `scripts/generate-notification-sounds.ts` - Added effect sound generation

## WebSocket Events

### Client to Server

```typescript
// effect:trigger
{
  type: 'effect:trigger',
  channelId: string,
  effectType: 'fireworks' | 'hearts' | 'thumbsUp' | 'confetti' | 'spaghettiMonster' | 'sparkles' | 'whaleAndPetunias' | 'timeToPause'
}
```

### Server to Client

```typescript
// effect:triggered (broadcast to channel)
{
  type: 'effect:triggered',
  effect: {
    id: string,
    type: VisualEffectType,
    channelId: string,
    serverId: string,
    triggeredBy: { userId: string, username: string },
    startedAt: number,
    duration: number
  }
}
```

## Permission

`USE_VISUAL_EFFECTS` (bit 21) - Required to send effects. Part of default permissions.

## Accessibility

- Effects respect `prefers-reduced-motion`: shows static emoji with fade instead of particle animation
- Sound can be independently toggled
- Volume control for effect sounds
- Master toggle to disable all effects

## User Settings

Persisted to localStorage:

- `effectsEnabled` - Show/hide effects (default: true)
- `soundEnabled` - Play effect sounds (default: true)
- `effectVolume` - Sound volume 0-100 (default: 70)

## Rate Limiting

- 5 second cooldown between effects per user
- Enforced server-side via Redis TTL
- Client shows cooldown indicator on buttons

## Implementation Notes

### Fireworks Enhancement (2026-01-18)

The fireworks effect was significantly enhanced using psychology-driven design principles:

**Visual Improvements**:

- Rocket rendering: Changed from simple orange circle to glowing flame shape with white-hot core
- Rocket sparks: Added 2-4 golden spark particles per frame trailing behind each rocket
- Rocket anticipation: Wobble effect that increases as rocket approaches peak for tension building
- Explosion particles: Increased from 30-60 to 100-250 particles depending on type
- Particle trails: Added 18-position history with fading alpha to show motion
- Additive blending: Uses `globalCompositeOperation: 'lighter'` for authentic light accumulation
- Multi-layer bloom: 3 glow layers (outer soft, medium, bright core) per particle

**Six Explosion Types** (randomly selected):

1. Chrysanthemum: Classic 150-200 particle spherical burst
2. Willow: 80-120 gold particles that droop gracefully (heavy gravity)
3. Ring: 60-80 particles expanding in perfect circle
4. Palm: 100-150 particles with upward cone, arcs and falls
5. Crossette: 20-30 particles that split into secondary bursts
6. Kamuro: 120-180 gold particles falling slowly

**Grand Finale Timing**:

- 0-55%: Normal rate (~1 rocket/sec)
- 55-80%: Build-up (2-4.5 rockets/sec)
- 80-100%: Rapid fire (5+ rockets/sec)
- Duration: Extended to 5s from 4s

**Color Palettes**: 9 palettes including warm (celebratory), cool (magical), and special (gold/silver)

**Technical Pattern**: All effects use the same particle system architecture with physics simulation, trails, and multi-layer bloom effects can be replicated across other effects as needed.

### Never Sleeps Enhancement (2026-01-27)

The "Never Sleeps" horror effect (inspired by The Ring) was enhanced to be more visible and recognizable:

**Visual Improvements**:

- Static noise: Increased opacity (0.15→0.35 Phase 1, 0.12→0.25 Phase 2), density (15%→30%), finer grain (4px→3px), faster updates (every 3→2 frames)
- Crack lines: Larger size (1-2px→3-4px main, 0.8-1.5px→2-3px branches), enhanced multi-layer glow (8px→15px outer, 4px→6px inner)
- Hair strands: Dense coverage (50→120 strands), thicker (1.5-3px→2.5-4px), wider spread (±60px→±120px), added 3px shadow for depth
- Face: Larger size (80px→180px), brighter color (#C8C8C8→#E8E8E8), much more visible (Phase 3: 0.35→0.6 alpha, Phase 4: 0.4→0.75 alpha)
- Eyes: Larger size (8%→12% of face), brighter glow (15px→25px shadow blur), enhanced pulsing (0.3±0.15→0.4±0.2 amplitude)
- Screen shake: More intense (8px→15px) during climax phase

**Five Phases** (6s total):

1. Static (0-1s): Dense VHS-style white noise
2. Cracking (1-2.5s): Bold white crack lines spreading from center with glow
3. Emergence (2.5-4.5s): Dense curtain of black hair falling, pale face emerging behind
4. Climax (4.5-5.5s): Face clearly visible with glowing eyes, violent screen shake
5. Fade (5.5-6s): Smooth fade to black

**Performance**: Maintains 60fps with 120 hair particles, enhanced static rendering, and multi-layer glow effects.

## Testing

### Unit Tests

- `visualEffects.test.ts` - Store state management, cooldown, settings
- `effect-handlers.test.ts` - WebSocket handler, permissions, rate limiting

### Manual Testing

1. Click effects button in channel header to open panel
2. Click fireworks button and observe 6 different explosion types
3. Verify rocket has flame shape with spark shower and wobble
4. Verify particle trails and additive glow on overlapping particles
5. Verify grand finale rapid-fire ending with multiple simultaneous explosions
6. Verify effect appears for all channel members
7. Test reduced motion mode
8. Test sound toggle and volume control
9. Verify permission denial without USE_VISUAL_EFFECTS

## Adding New Effects

See the [Adding Visual Effects Guide](../guides/adding-visual-effects.md) for step-by-step instructions on creating new effects.

## Future Enhancements

- [ ] Custom effect colors
- [ ] Target-specific effects (send to a specific user)
- [ ] Effect reactions to messages
- [ ] Custom server effects (uploadable animations)
- [ ] Effect statistics/history
