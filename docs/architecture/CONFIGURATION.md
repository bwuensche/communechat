# Configuration Reference

All environment variables and feature flags for Commune, organized by category.

See also: [`.env.example`](../../.env.example) (dev defaults), [`infrastructure/docker/.env.prod`](../../infrastructure/docker/.env.prod) (production template).

## Feature Flags

Features that can be toggled on/off. All are designed for graceful degradation — disabling a feature never breaks the platform.

### Vector Search (Semantic Search)

Uses Ollama + pgvector to enable semantic message and artifact search alongside keyword search.

| Variable                | Default                  | Description                          |
| ----------------------- | ------------------------ | ------------------------------------ |
| `VECTOR_SEARCH_ENABLED` | `false`                  | Enable semantic search               |
| `OLLAMA_URL`            | `http://localhost:11434` | Ollama server URL                    |
| `EMBEDDING_MODEL`       | `nomic-embed-text`       | Embedding model name                 |
| `EMBEDDING_DIMENSIONS`  | `768`                    | Vector dimensions (must match model) |

**Setup steps** (after Ollama container is running):

1. Pull the model: `docker exec commune-ollama ollama pull nomic-embed-text`
2. Set `VECTOR_SEARCH_ENABLED=true`
3. Restart gateway
4. Backfill existing data: `bun run infrastructure/scripts/backfill-embeddings.ts`

**When disabled**: Search falls back to keyword-only. No errors exposed to users.

**Resource cost**: Ollama uses ~1.5GB RAM and 1 CPU core. The `nomic-embed-text` model is ~275MB. Embedding latency is ~20ms per text.

See: [`docs/features/f041-semantic-search.md`](../features/f041-semantic-search.md)

### Auth Gate Mode

Controls how unresolved authorization routes are handled.

| Variable         | Default | Description                                        |
| ---------------- | ------- | -------------------------------------------------- |
| `AUTH_GATE_MODE` | auto    | `enforce` (403 on unresolved) or `warn` (log only) |

- **Development** (no `NODE_ENV` or `NODE_ENV=development`): defaults to `warn`
- **Production** (`NODE_ENV=production`): defaults to `enforce`

### Permission Projection Monitor

Background job that checks health of materialized permission projections.

| Variable                                    | Default           | Description                     |
| ------------------------------------------- | ----------------- | ------------------------------- |
| `PERMISSION_PROJECTION_MONITOR_ENABLED`     | `true`            | Enable the health monitor       |
| `PERMISSION_PROJECTION_MONITOR_INTERVAL_MS` | `600000` (10 min) | Check interval                  |
| `PERMISSION_PROJECTION_MONITOR_LOG_HEALTHY` | `false`           | Log when checks pass (verbose)  |
| `PERMISSION_PROJECTION_STALE_MINUTES`       | `30`              | Threshold for stale projections |

**When disabled**: No monitoring — stale or missing permission projections won't be detected automatically.

### WebSocket Limits

| Variable             | Default | Description                              |
| -------------------- | ------- | ---------------------------------------- |
| `MAX_WS_CONNECTIONS` | `10000` | Maximum concurrent WebSocket connections |

Prevents memory exhaustion from connection storms. Connections beyond this limit receive a 503.

## Infrastructure

### Database (PostgreSQL)

| Variable       | Default (dev)                                         | Description       |
| -------------- | ----------------------------------------------------- | ----------------- |
| `DATABASE_URL` | `postgresql://commune:commune@127.0.0.1:5433/commune` | Connection string |

Production uses pgvector image (`pgvector/pgvector:0.8.2-pg18`) for vector search support.

### Cache (Redis)

| Variable    | Default (dev)            | Description       |
| ----------- | ------------------------ | ----------------- |
| `REDIS_URL` | `redis://127.0.0.1:6379` | Connection string |

Production adds `REDIS_PASSWORD` for authentication.

### Media (LiveKit)

| Variable             | Default (dev)         | Description                         |
| -------------------- | --------------------- | ----------------------------------- |
| `LIVEKIT_URL`        | `ws://localhost:7880` | LiveKit WebRTC server URL           |
| `LIVEKIT_API_KEY`    | `devkey`              | API key (production: `commune-api`) |
| `LIVEKIT_API_SECRET` | `secret`              | API secret                          |

### Object Storage (SeaweedFS)

| Variable            | Default (dev)           | Description                  |
| ------------------- | ----------------------- | ---------------------------- |
| `S3_ENDPOINT`       | `http://localhost:8333` | S3-compatible endpoint       |
| `S3_ACCESS_KEY`     | `commune`               | Access key                   |
| `S3_SECRET_KEY`     | `commune123`            | Secret key                   |
| `S3_BUCKET_FILES`   | `commune-files`         | Bucket for file attachments  |
| `S3_BUCKET_AVATARS` | `commune-avatars`       | Bucket for avatars and icons |

Browsers never talk to S3 directly in production. Files, thumbnails, sounds, and feedback attachments are served through authenticated gateway proxy routes.

## Security

| Variable                 | Default                 | Description                       |
| ------------------------ | ----------------------- | --------------------------------- |
| `JWT_SECRET`             | (none)                  | Secret for JWT signing (required) |
| `JWT_ACCESS_EXPIRES_IN`  | `15m`                   | Access token lifetime             |
| `JWT_REFRESH_EXPIRES_IN` | `7d`                    | Refresh token lifetime            |
| `INTERNAL_API_KEY`       | (none)                  | Service-to-service API key        |
| `ALLOWED_ORIGINS`        | `http://localhost:5173` | Comma-separated CORS origins      |

## Admin Gateway

Environment variables specific to the admin-gateway (`apps/admin-gateway`). The admin-gateway also uses `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, and `NODE_ENV` from the sections above.

| Variable                   | Default                 | Description                                              |
| -------------------------- | ----------------------- | -------------------------------------------------------- |
| `ADMIN_PORT`               | `3005`                  | Admin gateway server port                                |
| `ADMIN_ALLOWED_ORIGINS`    | `http://localhost:5174` | CORS allowed origins (comma-separated)                   |
| `ADMIN_API_KEY`            | (disabled)              | Static secret for IaC programmatic access (min 32 chars) |
| `ADMIN_BOOTSTRAP_EMAIL`    | (disabled)              | Email for auto-created first admin (all 3 must be set)   |
| `ADMIN_BOOTSTRAP_USERNAME` | (disabled)              | Username for auto-created first admin                    |
| `ADMIN_BOOTSTRAP_PASSWORD` | (disabled)              | Password for auto-created first admin                    |

**API key auth**: When `ADMIN_API_KEY` is set, clients can authenticate with `Authorization: Bearer adminkey_<key>` instead of the JWT login flow. Designed for IaC tooling (Terraform, Pulumi, scripts).

**Auto-bootstrap**: When all three `ADMIN_BOOTSTRAP_*` vars are set and no global admins exist in the database, the first admin user is created automatically at startup. Idempotent — safe to leave configured.

## Application

| Variable   | Default                 | Description                           |
| ---------- | ----------------------- | ------------------------------------- |
| `PORT`     | `3000`                  | Gateway server port                   |
| `BASE_URL` | `http://localhost:5173` | Frontend URL (for invite/email links) |
| `NODE_ENV` | (none)                  | `development` or `production`         |

## Optional Integrations

| Variable            | Default | Description                              |
| ------------------- | ------- | ---------------------------------------- |
| `OPENAI_API_KEY`    | (empty) | OpenAI API key for agent integrations    |
| `ANTHROPIC_API_KEY` | (empty) | Anthropic API key for agent integrations |

## Platform Settings (Admin UI)

These are stored in the `platform_settings` database table and configurable via the admin dashboard (`/admin/settings`).

| Setting                 | Default   | Description                  |
| ----------------------- | --------- | ---------------------------- |
| `maxScreenShareQuality` | `1440p60` | Max screen share quality cap |
| `fileUploadMaxSizeMb`   | `25`      | Max file upload size in MB   |

Quality options: `720p30`, `1080p30`, `1080p60`, `1440p30`, `1440p60`

## Per-Server Settings (Server Owner)

Configurable by server owners via server settings UI. Stored in `servers.settings` JSONB column.

| Setting                 | Default            | Description                  |
| ----------------------- | ------------------ | ---------------------------- |
| `maxScreenShareQuality` | (platform default) | Server-level quality cap     |
| `fileUploadMaxSizeMb`   | (platform default) | Server-level upload size cap |
| `screenShareEnabled`    | `true`             | Toggle screen sharing        |
| `fileUploadEnabled`     | `true`             | Toggle file uploads          |

Server settings are capped by platform settings — a server cannot exceed the platform maximum.
