---
name: Crypto, Privacy & Supply Chain Audit (Apr 2026)
description: Full audit of JWT, password hashing, secrets, data protection/PII schema, and supply-chain. Key findings and confirmed-safe items.
type: project
---

Audit date: 2026-04-16. Scope: cryptography/secrets, data protection/privacy, supply-chain/deps.

**Why:** Requested security scan to find vulnerabilities before attackers. Three-dimension audit.

**How to apply:** Reference these findings when reviewing auth, secret handling, schema, or deps changes.

## Dimension 1: Cryptography & Secret Management

### Confirmed SAFE

- JWT: HS256 via jose@6.2.2, algorithm pinned in verifyToken (`algorithms: ["HS256"]`). Audience separation `commune-api` vs `commune-admin-api`. Secret decoded as hex/base64/UTF-8 correctly. Production fail-closed.
- Argon2id: RFC 9106 SECOND RECOMMENDED params (t=3, p=4, m=64MiB) in `packages/gateway-shared/src/password.ts`. Concurrency semaphore (MAX=2) prevents OOM. Double-hash architecture (SHA-256 client-side + Argon2id server-side) correct.
- CSRF token: `crypto.randomBytes(32).toString("hex")` — CSPRNG, 256 bits entropy.
- Invite codes: `nanoid(8)` via nanoid@5.1.9 (uses `crypto.getRandomValues`). 8 chars = ~52 bits. Acceptable for transient codes.
- Verification tokens: `nanoid(64)` — CSPRNG, ~381 bits entropy. NOT hashed before DB storage (medium risk — see below).
- S3 credentials: `getS3Credentials()` throws in production if absent. Dev defaults only in non-production.
- Dev bootstrap secret: `crypto.randomBytes(32)` generated, written mode 0600, gitignored. Production hard short-circuits.
- `.env` and `.env.local` NOT tracked by git (confirmed via `git ls-files` exit 1). `.env.example` tracked appropriately.
- jose override `livekit-server-sdk>jose: ^6.0.0` — CONFIRMED EFFECTIVE: pnpm-lock.yaml shows `jose: 6.2.2` for both `livekit-client` and `livekit-server-sdk` in resolved deps section. No jose@5.x in lockfile.
- `pnpm audit --prod --json`: 0 vulnerabilities (all severities) as of 2026-04-16. 396 prod deps, 0 high/critical.
- No hardcoded production secrets found in source.
- No `Math.random` in security contexts — only in visual effects (canvas particles, fireworks), slash commands (cosmetic), dashboard charts (admin), and WS effect-handlers (cosmetic). All safe.
- No `createHash("md5")` or `createHash("sha1")` in any security context (search returned 0 results).

### MEDIUM Issues Found

- **Verification token stored plaintext** (`packages/db/src/schema.ts:75`, `apps/gateway/src/modules/auth/service.ts:131,216`): `verificationToken` (nanoid(64)) stored unencrypted in `user_credentials`. If DB is breached, attacker can verify any pending account. Fix: SHA-256 hash before storage, compare hashed version.
- **LIVEKIT_API_KEY dev fallback without prod guard** (`apps/gateway/src/platform/livekit.ts:13`): Returns `"commune-api"` if env var absent in non-production. The API KEY label is not sensitive by itself (only the SECRET matters). LOW-MEDIUM.

### HIGH Issue Found

- **LiveKit webhook JWT verification has no algorithm restriction** (`apps/gateway/src/platform/livekit-webhook.ts:116`): `jwtVerify(token, secret)` called without `{ algorithms: [...] }` option. An attacker who can forge a LiveKit webhook with a `"alg": "none"` JWT could spoof room events (participant join/leave, recording completion). Fix: add `algorithms: ["HS256"]` to jwtVerify options. This is the same jose library used in the main JWT path.

### LOW Issues Found

- **`scripts/create-admin.ts` broken import** (`scripts/create-admin.ts:33`): Imports `hashPassword` from `"../apps/gateway/src/lib/password"` which was deleted (the `lib/` directory no longer exists; `platform/password.ts` is the correct path). `pnpm db:admin` will throw `ERR_MODULE_NOT_FOUND`. The `infrastructure/scripts/create-admin.sh` (used in prod) is correct — it uses the bundled `hash-password.js` inside the Docker container. The TypeScript development script is broken. Fix: update import to `"../apps/gateway/src/platform/password"` or better to `"../packages/gateway-shared/src/password"`.

## Dimension 2: Data Protection & Privacy

### PII Inventory

- `user_credentials.email` — plaintext, indexed. No DB-level encryption. Standard for this architecture.
- `global_activity_logs.ip_address` — plaintext IPv4/IPv6 varchar(45). No retention policy.
- `user_login_history.ip_address` — plaintext varchar(45). No retention policy.
- `audit_logs.metadata.ip` — plaintext in JSONB.
- `feedback_reports.system_info` — JSONB: userAgent, platform, screenWidth/Height, currentUrl (includes URL path). Collected automatically by frontend. No expiry.
- `user_login_history` — stores success/failure per login including IP. No cleanup job scheduled.
- `global_activity_logs` — stores admin actions with IP+userAgent. No cleanup job scheduled.
- All message content, DM content stored plaintext in DB (encrypted at rest only if PG volume is encrypted at OS layer).
- `actors.avatarUrl` and `files` s3Keys — object storage keys, no DB-level encryption.

### GDPR/Data Rights

- No user-facing self-service account deletion endpoint found. Admin-only delete via `apps/admin-gateway/src/modules/admin/service.ts:deleteUser()`.
- No data export (portability) endpoint found.
- No privacy policy or data retention documentation in `docs/` directory.

### Retention

- Scheduled cleanup jobs (all confirmed in `apps/gateway/src/index.ts`):
  - `cleanupOldActivityEvents(30)` — agent activity events, 30 days.
  - `cleanupOldAuditLogs(90)` — server audit logs, 90 days.
  - `cleanupOldDeliveries(7)` — webhook delivery log (requestBody), 7 days.
  - `cleanupOldMessageNonces(7)` — message dedup nonces, 7 days.
- NO cleanup for: `user_login_history`, `global_activity_logs`, `feedback_reports`, `embeddings`.
- Soft-deleted messages retain content indefinitely (only `deletedAt` flag set).

### Column Sensitivity

- No sensitive columns encrypted at DB application layer (passwords Argon2-hashed, tokens SHA-256-hashed in API tokens table).
- `verificationToken` stored plaintext (see Crypto section above).

## Dimension 3: Supply Chain & Dependency Risk

### Confirmed SAFE

- `pnpm audit --prod`: 0 vulnerabilities across 396 prod dependencies.
- `jose@6.2.2` is the only jose version in the entire lockfile — override is effective.
- All application Dockerfiles (gateway, admin-gateway, web, db migrate) use digest-pinned `node:22.22.2-slim@sha256:f3a68cf...` and `oven/bun:1.3.12@sha256:8956c7...` / `oven/bun:1.3.12-slim@sha256:d3c709...`.
- `pnpm install --frozen-lockfile` in all Docker build stages — lockfile integrity enforced.
- `pnpm.onlyBuiltDependencies: ["argon2"]` — only argon2 runs a build script (expected, it's a native addon).
- `openclaw/` and `openclaw-commune/` are sibling directories, NOT workspace members. The main monorepo `pnpm-workspace.yaml` covers only `packages/*`, `apps/*`, `services/*`, `tools/*`. No openclaw imports in any main workspace TypeScript source. They have their own `pnpm-lock.yaml` and are isolated.
- `nanoid@5.1.9` uses `crypto.getRandomValues` (CSPRNG). No `nanoid/non-secure` or `customRandom` imports found in workspace.

### MEDIUM Issues Found

- **Third-party Docker images in prod-compose lack digest pins** (`infrastructure/docker/docker-compose.prod.yml`): 8 third-party images tagged by version/tag only, no `@sha256:...` digest: `tecnativa/docker-socket-proxy:0.4.2`, `traefik:v3.6`, `ldez/traefik-certs-dumper:v2.11.0`, `pgvector/pgvector:0.8.2-pg18`, `redis:8-alpine`, `livekit/livekit-server:v1.10.1`, `chrislusf/seaweedfs:4.20`, `ollama/ollama:0.20.5`. A registry tag can be re-pointed at a malicious image without version number change. Fix: pin each with `@sha256:DIGEST` (use `docker buildx imagetools inspect image:tag` or `docker manifest inspect` to get digests).
- **`redis:8-alpine` tag is a moving target** — "alpine" suffix on latest tag means it tracks patch updates automatically. In a security context this is acceptable for Redis (not a secret container) but note it could pull untested patches. Lower risk than other images since Redis is internal-network-only.

### LOW Issues Found

- No dev dependencies leaking into prod bundles — gateway Dockerfile bundles only `apps/gateway/src/index.ts` and `apps/gateway/src/hash-password.ts`, with `--external argon2/sharp/music-metadata`. Runtime stage uses separate `runtime-package.json` with `--production` install.
- No git-hosted or typo-squat-risk packages identified in workspace `package.json` files.
- `chrislusf/seaweedfs` — this is the original developer's image (Chris Lu). The project has a history of abandoned maintenance; community now uses `seaweedfs/seaweedfs`. Low practical risk since it's a pinned version in an internal network, but should be migrated to maintained image.
