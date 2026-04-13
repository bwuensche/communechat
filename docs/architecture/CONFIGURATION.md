# Configuration Reference

All environment variables and feature flags for Commune, organized by category.

See also: [`.env.example`](../../.env.example) (dev defaults), `infrastructure/docker/docker-compose.prod.yml` (production deployment).

## Feature Flags

Features that can be toggled on/off. All are designed for graceful degradation — disabling a feature never breaks the platform.

### Vector Search

Uses pgvector + a pluggable embedding backend to enable semantic message and artifact search alongside keyword search. Two providers are supported: **Ollama** (default, local model server) and **TEI** (Hugging Face Text Embeddings Inference, recommended for production).

| Variable                | Default                  | Description                                                                                                                         |
| ----------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `VECTOR_SEARCH_ENABLED` | `false`                  | Enable semantic search                                                                                                              |
| `EMBEDDING_PROVIDER`    | `ollama`                 | Embedding backend: `ollama` or `tei`                                                                                                |
| `OLLAMA_URL`            | `http://localhost:11434` | Ollama server URL (used when `EMBEDDING_PROVIDER=ollama`)                                                                           |
| `TEI_URL`               | `http://localhost:8080`  | TEI server URL (used when `EMBEDDING_PROVIDER=tei`)                                                                                 |
| `EMBEDDING_MODEL`       | `nomic-embed-text`       | Model name stored in DB for provenance. For TEI, set to the model you launched the server with (e.g. `Qwen/Qwen3-Embedding-0.6B`)   |
| `EMBEDDING_DIMENSIONS`  | `768`                    | Vector dimensions — must match model output. Validated at runtime; mismatches logged as errors. Use `1024` for Qwen3-Embedding-0.6B |

**Setup with Ollama** (default):

1. Pull the model: `docker exec commune-ollama ollama pull nomic-embed-text`
2. Set `VECTOR_SEARCH_ENABLED=true`
3. Restart gateway

**Setup with TEI + Qwen3-Embedding-0.6B** (recommended for production):

1. Start TEI: `docker run --rm -p 8080:80 ghcr.io/huggingface/text-embeddings-inference:cpu-1.6 --model-id Qwen/Qwen3-Embedding-0.6B`
2. Set `EMBEDDING_PROVIDER=tei`, `TEI_URL=http://localhost:8080`, `EMBEDDING_DIMENSIONS=1024`, `EMBEDDING_MODEL=Qwen/Qwen3-Embedding-0.6B`
3. Set `VECTOR_SEARCH_ENABLED=true`
4. Restart gateway

**When disabled**: Search falls back to keyword-only. No errors exposed to users.

**Resource cost (Ollama)**: ~1.5 GB RAM, ~275 MB model. ~20 ms embedding latency.  
**Resource cost (TEI + Qwen3-0.6B)**: ~1.2 GB RAM on CPU. ~15 ms embedding latency. Supports GPU for faster inference.

See: [`docs/features/f041-semantic-search.md`](../features/f041-semantic-search.md)

### Registration Control

Controls whether users can self-register accounts. When disabled, only admins can create users.

| Variable               | Default           | Description                                                                                                |
| ---------------------- | ----------------- | ---------------------------------------------------------------------------------------------------------- |
| `REGISTRATION_ENABLED` | `true` (implicit) | Set to `false` to disable user self-registration platform-wide. Hard override — locks the admin UI toggle. |

**When set to `false`**: The public registration endpoint returns 403, the frontend hides the register link and redirects `/register` to `/login`. Admin user creation via the admin dashboard is unaffected.

**When unset or any other value**: Registration follows the `registrationEnabled` platform setting (configurable via admin UI, default `true`).

### Auth Gate Mode

Controls how unresolved authorization routes are handled.

| Variable         | Default                         | Description                                                 |
| ---------------- | ------------------------------- | ----------------------------------------------------------- |
| `AUTH_GATE_MODE` | `enforce` (prod) / `warn` (dev) | `enforce` rejects unresolved routes (403), `warn` logs only |

Behavior is determined by `NODE_ENV`:

- **Development** (`NODE_ENV` unset or `development`): defaults to `warn`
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

**Observability**: The monitor emits Prometheus metrics (`commune_jobs_completed_total{type="permission_projection"}`, `commune_jobs_failed_total`, `commune_jobs_duration_seconds`) tracking whether the monitor itself runs. Health findings (missing/stale projections) are logged at ERROR/WARN levels — queryable in Grafana via Loki. Consider setting `LOG_HEALTHY=true` in production for baseline visibility.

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

| Variable             | Default (dev)         | Description                                                                                                        |
| -------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `LIVEKIT_URL`        | `ws://localhost:7880` | LiveKit WebRTC server URL                                                                                          |
| `LIVEKIT_API_KEY`    | `commune-api`         | API key label (must match LiveKit server's `LIVEKIT_KEYS` config). Not a secret — identifies which key-pair to use |
| `LIVEKIT_API_SECRET` | (none, **required**)  | API secret for token generation and webhook verification                                                           |

In development, missing `LIVEKIT_API_SECRET` skips webhook verification with a warning. In production, it's required — the gateway throws on startup if unset.

### Object Storage (SeaweedFS)

| Variable            | Default (dev)           | Description                  |
| ------------------- | ----------------------- | ---------------------------- |
| `S3_ENDPOINT`       | `http://127.0.0.1:8333` | S3-compatible endpoint       |
| `S3_REGION`         | `us-east-1`             | S3 region (required by SDK)  |
| `S3_ACCESS_KEY`     | `commune`               | Access key                   |
| `S3_SECRET_KEY`     | `commune123`            | Secret key                   |
| `S3_BUCKET_FILES`   | `commune-files`         | Bucket for file attachments  |
| `S3_BUCKET_AVATARS` | `commune-avatars`       | Bucket for avatars and icons |

Browsers never talk to S3 directly in production. Files, thumbnails, sounds, and feedback attachments are served through authenticated gateway proxy routes.

## Security

| Variable                 | Default                 | Description                                                    |
| ------------------------ | ----------------------- | -------------------------------------------------------------- |
| `JWT_SECRET`             | (none)                  | Secret for JWT signing (required)                              |
| `JWT_ACCESS_EXPIRES_IN`  | `15m`                   | Access token lifetime                                          |
| `JWT_REFRESH_EXPIRES_IN` | `7d`                    | Refresh token lifetime                                         |
| `INTERNAL_API_KEY`       | (none)                  | Service-to-service API key (used in production Docker Compose) |
| `ALLOWED_ORIGINS`        | `http://localhost:5173` | Comma-separated CORS origins                                   |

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

| Variable     | Default                 | Description                                  |
| ------------ | ----------------------- | -------------------------------------------- |
| `PORT`       | `3000`                  | Gateway server port                          |
| `BASE_URL`   | `http://localhost:5173` | Frontend URL (for invite/email links)        |
| `PUBLIC_URL` | `http://localhost:3000` | Gateway public URL (for webhook ingest URLs) |
| `NODE_ENV`   | (none)                  | `development` or `production`                |

## Observability

| Variable     | Default (dev / prod) | Description                                                                   |
| ------------ | -------------------- | ----------------------------------------------------------------------------- |
| `LOG_LEVEL`  | `debug` / `info`     | Minimum log level: `trace`, `debug`, `info`, `warning`, `error`, `fatal`      |
| `GIT_COMMIT` | `dev`                | Git commit hash for `commune_build_info` Prometheus gauge (set in Dockerfile) |

Logging outputs pretty-formatted text in development and JSON Lines in production (for Grafana Loki ingestion). See [`docs/concepts/logging.md`](../concepts/logging.md).

Prometheus metrics are exposed at `GET /metrics` on both gateways (main :3000, admin :3005). See [`docs/concepts/observability.md`](../concepts/observability.md).

## Optional Integrations

| Variable            | Default | Description                                                              |
| ------------------- | ------- | ------------------------------------------------------------------------ |
| `OPENAI_API_KEY`    | (empty) | OpenAI API key for agent integrations (used by external bots service)    |
| `ANTHROPIC_API_KEY` | (empty) | Anthropic API key for agent integrations (used by external bots service) |

## Platform Settings (Admin UI)

These are stored in the `platform_settings` database table and configurable via the admin dashboard (`/admin/settings`).

| Setting                 | Default   | Description                                                              |
| ----------------------- | --------- | ------------------------------------------------------------------------ |
| `registrationEnabled`   | `true`    | Whether user self-registration is enabled (can be overridden by env var) |
| `maxScreenShareQuality` | `1440p60` | Max screen share quality cap                                             |
| `fileUploadMaxSizeMb`   | `25`      | Max file upload size in MB                                               |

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
