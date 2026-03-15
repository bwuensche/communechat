# Plan: Phase 2 - Connection Pooling & Type Safety

**Author**: Claude | **Created**: 2026-03-15 | **Status**: 🚧 In Progress

## Overview

Phase 2 of the backend optimization initiative: (1) replace per-request Redis connection acquisition in the Rust media service with a persistent `ConnectionManager`, (2) add explicit connection pool configuration to the TypeScript DB client, and (3) replace unsafe `serde_json::Value` mutation in screen share with typed `VoiceParticipant` deserialization.

## Approach

**Option A: ConnectionManager (Chosen)** — Modify `AppState` to hold `redis::aio::ConnectionManager` instead of `redis::Client`. ConnectionManager maintains a persistent multiplexed connection and implements `Clone` cheaply (Arc-based). All `get_multiplexed_async_connection().await?` calls become `state.redis.clone()`.

**Option B: deadpool-redis** — True connection pool. Rejected: overkill for media service's modest request volume, adds dependency.

## Implementation Steps

1. [x] Update redis crate version in `Cargo.toml`
2. [x] Change `AppState.redis` to `ConnectionManager`, propagate errors with `?` in `main()`
3. [x] Replace connection acquisition in voice module (3 sites)
4. [x] Replace connection acquisition in screen module (4 sites)
5. [x] Replace `serde_json::Value` mutation with typed `VoiceParticipant` in screen share (2 sites)
6. [x] Add DB pool config to `packages/db/src/client.ts`
7. [x] Verify: `cargo build`, `cargo test`, `pnpm test`

## Risks

| Risk                                 | Mitigation                                             |
| ------------------------------------ | ------------------------------------------------------ |
| Redis crate API changes              | Run `cargo check` after upgrade                        |
| ConnectionManager reconnect behavior | Auto-reconnects transparently; tested                  |
| DB pool size 20 too high/low         | Reasonable default; configurable via env var follow-up |

## Execution Log

### Session 1 - 2026-03-15

**Completed**: All 7 steps implemented

**Changes**:

- `services/media/Cargo.toml` — redis 0.25 → 0.27, updated features
- `services/media/src/main.rs` — AppState uses ConnectionManager, main() returns Result, proper error propagation
- `services/media/src/voice/mod.rs` — 3× `get_multiplexed_async_connection()` → `clone()`
- `services/media/src/screen/mod.rs` — 4× connection replacement + 2× typed VoiceParticipant deserialization
- `packages/db/src/client.ts` — Added pool config (max: 20, idle_timeout: 30, connect_timeout: 10)
