# Plan: Consolidate Rust Media Service into Gateway

**Author**: Agent | **Created**: 2026-03-16 | **Status**: Draft

## Overview

Eliminate the standalone Rust media service (`services/media/`) by moving its functionality — LiveKit token generation, voice participant state management, and screen share coordination — directly into the gateway's voice module. This removes Rust from the tech stack, eliminates an inter-service HTTP hop, and consolidates split-brain Redis state management into a single service.

## Prerequisites

- [x] Read feature specs: F006 (Voice Rooms), F007 (Screen Share)
- [x] Read architecture: ADR-002 (TypeScript/Rust Split), ADR-003 (LiveKit for Media)
- [x] Read LEARNINGS.md (L002: TTL refresh strategy)
- [x] Audit all media service references across codebase

## Approach

### Option A: Direct Consolidation (Recommended)

**Description**: Add `livekit-server-sdk` (official JS SDK) to the gateway. Replace all `fetch()` calls to the media service with direct function calls within the voice service module. Extract a `livekit.ts` module for token generation. Consolidate Redis state management that was split between gateway and media service.

**Pros**:

- Single source of truth for Redis voice state (no split-brain)
- Eliminates network hop latency on every voice join/leave
- One language, one toolchain, one deployment
- Tests become simpler (no `fetch` mocking for internal calls)

**Cons**:

- Must update production deployment infrastructure
- ADR-002 needs superseding

**Effort**: M

### Option B: Keep Rust, rewrite in TypeScript as separate service

**Why not chosen**: Adds complexity of a separate service without Rust's benefits. If the logic lives in its own process, the network hop remains.

## Implementation Steps

### Phase 1: Add LiveKit JS SDK & Token Generation

1. [ ] Add `livekit-server-sdk` dependency to gateway
   - **Files**: `apps/gateway/package.json`
   - **Details**: `pnpm add livekit-server-sdk --filter @commune/gateway`

2. [ ] Create LiveKit token generation module
   - **Files**: `apps/gateway/src/platform/livekit.ts`
   - **Details**: Port from `services/media/src/livekit/mod.rs`. Use `AccessToken` from `livekit-server-sdk`. API key hardcoded as `"commune-api"`, secret from `LIVEKIT_API_SECRET` env. 1-hour TTL. Export `generateLiveKitToken(userId, username, roomName, canPublish, canSubscribe)` and `getLiveKitUrl()`.

3. [ ] Write unit tests for token generation
   - **Files**: `apps/gateway/src/platform/livekit.test.ts`
   - **Details**: Test JWT format (3 dot-separated parts), test missing env vars, test grant permissions.

### Phase 2: Consolidate Voice & Screen Share Logic

4. [ ] Add screen share Redis operations to voice service
   - **Files**: `apps/gateway/src/modules/voice/service.ts`
   - **Details**: Port `screenshareKey()`, `getActiveScreener()`, `startScreenShareInRedis()`, `stopScreenShareInRedis()`, `forceStopScreenShare()` from `services/media/src/screen/mod.rs`. Use `setnx` for atomic single-screener enforcement. Use ioredis which already exists.

5. [ ] Replace `fetch()` calls with direct Redis + token operations
   - **Files**: `apps/gateway/src/modules/voice/service.ts`
   - **Details**:
     - `joinVoiceChannel()`: Replace media service fetch with: generate token via `generateLiveKitToken()`, create participant record, `hset` to Redis, `expire` TTL, get all participants. Return token + URL + participants directly.
     - `leaveVoiceChannel()`: Replace media service fetch with: `forceStopScreenShare()`, `hdel` participant from Redis, refresh TTL.
     - `getVoiceChannelState()`: Replace media service fetch with direct `getParticipants()` call (already exists in gateway).
     - `startScreenShare()`: Replace media service fetch with direct `startScreenShareInRedis()`. The function already does permission checks locally.
     - `stopScreenShare()`: Replace media service fetch with direct `stopScreenShareInRedis()`.
   - **Boyscout**: Remove `MEDIA_SERVICE_URL` constant, remove `MEDIA_SERVICE_ERROR` from error type, remove "graceful degradation" patterns that only existed because of the network hop.
   - **Boyscout**: The `addParticipant()` and `removeParticipant()` helpers that existed in Rust can be extracted as clean helper functions in the service, consolidating the Redis writes that were previously split between gateway (state updates) and media service (join/leave).

6. [ ] Remove `MEDIA_SERVICE_ERROR` from error mapping
   - **Files**: `apps/gateway/src/platform/route-helpers.ts`
   - **Details**: Remove `MEDIA_SERVICE_ERROR: 502` entry. Add `LIVEKIT_ERROR: 500` as replacement for token generation failures.

### Phase 3: Update Tests

7. [ ] Update service unit tests
   - **Files**: `apps/gateway/src/modules/voice/service.test.ts`
   - **Details**: Remove all `global.fetch` mocking. Add direct Redis mock assertions for join/leave/screen share operations. Add tests for screen share SETNX atomicity (mock `setnx` returning false = already sharing). Test `forceStopScreenShare` cleanup on leave.

8. [ ] Update route tests
   - **Files**: `apps/gateway/src/modules/voice/routes.test.ts`
   - **Details**: Tests mock the service layer, so route tests should mostly still pass. Update any error code assertions that referenced `MEDIA_SERVICE_ERROR`.

9. [ ] Add LiveKit token integration test
   - **Files**: `apps/gateway/src/platform/livekit.test.ts`
   - **Details**: Test with mock env vars, verify token structure.

### Phase 4: Remove Rust Service & Update Infrastructure

10. [ ] Remove the Rust media service directory
    - **Files**: `services/media/` (entire directory)

11. [ ] Update workspace configuration
    - **Files**: `pnpm-workspace.yaml`, `start.sh`
    - **Details**: The workspace glob `services/*` still works for other services. Remove port 3002 kill from `start.sh`.

12. [ ] Update production Docker configuration
    - **Files**: `infrastructure/docker/docker-compose.prod.yml`
    - **Details**: Remove `media` service definition. Remove `MEDIA_SERVICE_URL` from gateway environment. Remove media health check from deploy script.

13. [ ] Update build/deploy scripts
    - **Files**: `infrastructure/scripts/build-push.sh`, `infrastructure/scripts/deploy.sh`
    - **Details**: Remove `media:services/media/Dockerfile` from build targets. Remove media service health check from deploy.

### Phase 5: Update Documentation

14. [ ] Supersede ADR-002 and update ADR-003
    - **Files**: `docs/adr/002-typescript-rust-split.md`, `docs/adr/003-livekit-for-media.md`
    - **Details**: Create new ADR for the consolidation decision. Mark ADR-002 as superseded.

15. [ ] Update architecture docs
    - **Files**: `docs/architecture/components/media-service.md`, `docs/architecture/COMPONENTS.md`, `docs/architecture/INDEX.md`, `CLAUDE.md`
    - **Details**: Remove media service references. Update gateway component doc to include voice/LiveKit responsibilities.

16. [ ] Update feature docs and changelog
    - **Files**: `WHATS_NEW.md`, `docs/features/f006-voice-rooms.md`, `docs/features/f007-screen-share.md`, `LEARNINGS.md`
    - **Details**: Add WHATS_NEW entry. Update feature docs to reference gateway instead of media service. Update LEARNINGS L002 to note TTL constant is now only in gateway.

## Test Strategy

| Test Type   | Coverage                                         | Location                                                       |
| ----------- | ------------------------------------------------ | -------------------------------------------------------------- |
| Unit        | Token generation, screen share SETNX, join/leave | `apps/gateway/src/platform/livekit.test.ts`, `service.test.ts` |
| Unit        | Route error mapping                              | `apps/gateway/src/modules/voice/routes.test.ts`                |
| Integration | API endpoints (existing)                         | `apps/gateway/src/__integration__/voice.test.ts`               |

**Key test cases**:

- [ ] Token generation produces valid 3-part JWT
- [ ] Join creates participant in Redis, returns token
- [ ] Leave removes participant, force-stops screen share
- [ ] Screen share SETNX prevents concurrent sharers
- [ ] Screen share re-start by same user succeeds
- [ ] State updates (mute/deafen/speaking) work unchanged
- [ ] Missing LIVEKIT_API_SECRET returns appropriate error

## Risks & Mitigations

| Risk                                                 | Impact | Likelihood | Mitigation                                                            |
| ---------------------------------------------------- | ------ | ---------- | --------------------------------------------------------------------- |
| `livekit-server-sdk` API differs from Rust SDK       | M      | L          | SDK is well-documented, token generation is a standard JWT operation  |
| Production deployment still references media service | H      | M          | Verify docker-compose and deploy scripts are updated before deploying |
| Redis key format incompatibility                     | H      | L          | Same key formats used — verified in code review                       |

## Review Checklist

- [x] Approach aligns with simplification goals
- [x] All media service references identified (grep for MEDIA_SERVICE, 3002, media-service)
- [x] Test strategy covers all existing behavior
- [x] Documentation update list is complete
- [x] ADR-002 will be properly superseded (not just deleted)

---

## Execution Log

### Session 1 - 2026-03-16

**Completed**:

- Analysis and plan creation

**Next**:

- Phase 1: Add livekit-server-sdk and create token module
