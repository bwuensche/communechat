# Media Service

Voice, video, and screen sharing for Commune. Written in Rust.

## Overview

The Media Service handles all real-time media:

- Voice room management
- Screen share coordination
- LiveKit integration
- Participant state management

## Quick Start

**Recommended**: Use `pnpm dev` from the project root - the media service starts automatically.

**Standalone mode**:

```bash
cd services/media
cargo build
cargo run    # Starts on :3002
```

**Note**: As of 2026-01-13, the media service has a `package.json` wrapper that integrates with the monorepo tooling, so `pnpm dev` now includes it automatically.

## Architecture

```
┌─────────────┐     ┌─────────────┐     ┌─────────────┐
│   Gateway   │────▶│   Media     │────▶│   LiveKit   │
│             │HTTP │   Service   │     │   Server    │
└─────────────┘     └──────┬──────┘     └─────────────┘
                           │
                           │ Pub/Sub
                           ▼
                    ┌─────────────┐
                    │    Redis    │
                    └─────────────┘
```

## API Endpoints

| Method | Path                                 | Description        |
| ------ | ------------------------------------ | ------------------ |
| POST   | /rooms/:channelId/join               | Join voice room    |
| POST   | /rooms/:channelId/leave              | Leave voice room   |
| GET    | /rooms/:channelId/participants       | List participants  |
| POST   | /rooms/:channelId/screen-share/start | Start screen share |
| POST   | /rooms/:channelId/screen-share/stop  | Stop screen share  |

See [Media Service API](../../docs/architecture/components/media-service.md) for full API.

## Directory Structure

```
services/media/
├── MODULE.md           # This file
├── Cargo.toml
├── src/
│   ├── main.rs         # Entry point
│   ├── livekit/        # LiveKit client
│   │   ├── mod.rs
│   │   ├── client.rs
│   │   └── token.rs
│   ├── voice/          # Voice room logic
│   │   └── mod.rs
│   └── screen/         # Screen share logic
│       └── mod.rs
└── tests/
    └── integration.rs
```

## Key Patterns

### Room Join Flow

```rust
// 1. Create or get LiveKit room
// 2. Generate access token with grants
// 3. Update participant state in Redis
// 4. Publish voice:join event
// 5. Return token to client
```

### Token Generation

```rust
use livekit_api::access_token::{AccessToken, VideoGrants};

let grants = VideoGrants {
    room: Some(room_name.to_string()),
    room_join: true,
    can_publish: true,
    can_subscribe: true,
    ..Default::default()
};

let token = AccessToken::new(&api_key, &api_secret)?
    .with_identity(&user_id)
    .with_grants(grants)
    .to_jwt()?;
```

### Event Publishing

```rust
// Publish to: server:{serverId}:voice
redis.publish(
    &format!("server:{}:voice", server_id),
    &serde_json::to_string(&VoiceEvent::Join { user_id, channel_id })?,
).await?;
```

## Environment Variables

```bash
PORT=3002
REDIS_URL=redis://localhost:6379
LIVEKIT_URL=ws://localhost:7880
LIVEKIT_API_KEY=devkey
LIVEKIT_API_SECRET=secret
```

## Dependencies (Cargo.toml)

```toml
[dependencies]
tokio = { version = "1", features = ["full"] }
axum = "0.7"
livekit-api = "0.3"
redis = { version = "0.25", features = ["tokio-comp"] }
serde = { version = "1", features = ["derive"] }
serde_json = "1"
```

## Related Docs

- [LiveKit Integration](../../docs/architecture/INTEGRATIONS.md#livekit)
- [ADR-003: LiveKit for Media](../../docs/adr/003-livekit-for-media.md)
- [F006: Voice Rooms](../../docs/features/) (coming soon)
