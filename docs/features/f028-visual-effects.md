# F028: Visual Effects

## Overview

Visual Effects allows users to send screen-wide particle animations that all members of a channel can see simultaneously. Effects include fireworks, hearts, thumbs up, confetti, sparkles, and the Flying Spaghetti Monster - adding a fun, interactive element to channel conversations.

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

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Animation | Canvas-based particle system | Full control over physics, no external dependencies |
| UI placement | ChannelHeader button | Follows soundboard pattern, easy access |
| Panel style | Right-side sliding panel | Matches soundboard pattern for consistency |
| Sound integration | Reuse AudioService | Leverages existing audio infrastructure |
| Rate limiting | 5 seconds per user | Prevents spam while allowing engagement |

### Effect Types

| Effect | Description | Duration | Sound |
|--------|-------------|----------|-------|
| Fireworks | Rockets explode into colorful particle bursts | 4s | Launch whistle + pop |
| Hearts | Floating hearts rise with gentle sway | 3s | Soft ascending chime |
| Thumbs Up | Rising thumbs with wobble animation | 3s | Click/pop |
| Confetti | Colorful paper pieces falling with spin | 4s | Party horn fanfare |
| Sparkles | Twinkling stars across the screen | 3s | Twinkling chimes |
| Spaghetti Monster | FSM with wiggling noodle tentacles | 5s | Silly wobble |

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

**UI Components**:
- `apps/web/src/components/VisualEffectsOverlay/VisualEffectsOverlay.tsx`
- `apps/web/src/components/VisualEffectsPanel/VisualEffectsPanel.tsx`
- `apps/web/src/components/VisualEffectsPanel/EffectButton.tsx`

**Sounds**:
- `apps/web/public/sounds/effect-*.wav` (6 procedural sounds)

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
  effectType: 'fireworks' | 'hearts' | 'thumbsUp' | 'confetti' | 'spaghettiMonster' | 'sparkles'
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

## Testing

### Unit Tests
- `visualEffects.test.ts` - Store state management, cooldown, settings
- `effect-handlers.test.ts` - WebSocket handler, permissions, rate limiting

### Manual Testing
1. Click effects button in channel header to open panel
2. Click effect button to trigger (verify 5s cooldown)
3. Verify effect appears for all channel members
4. Test reduced motion mode
5. Test sound toggle and volume control
6. Verify permission denial without USE_VISUAL_EFFECTS

## Future Enhancements

- [ ] Custom effect colors
- [ ] Target-specific effects (send to a specific user)
- [ ] Effect reactions to messages
- [ ] Custom server effects (uploadable animations)
- [ ] Effect statistics/history
