# Dependency Audit Report

Generated: 2026-04-16

---

## npm Packages

### Patch Updates (safe to apply)

| Package                  | Current     | Latest  | Dependents                                                                                                    |
| ------------------------ | ----------- | ------- | ------------------------------------------------------------------------------------------------------------- |
| @hono/node-server        | 1.19.13     | 1.19.14 | @commune/gateway                                                                                              |
| @types/bun (dev)         | 1.3.10      | 1.3.12  | @commune/admin-gateway, @commune/gateway                                                                      |
| hono                     | 4.12.12     | 4.12.14 | @commune/admin, @commune/admin-gateway, @commune/cli, @commune/gateway, @commune/gateway-shared, @commune/web |
| ioredis                  | 5.10.0      | 5.10.1  | @commune/test-utils, @commune/utils                                                                           |
| livekit-server-sdk       | 2.15.0      | 2.15.1  | @commune/gateway                                                                                              |
| markdown-to-jsx          | 9.7.9       | 9.7.15  | @commune/web                                                                                                  |
| nanoid                   | 5.1.6/5.1.7 | 5.1.9   | @commune/admin-gateway, @commune/cli, @commune/gateway, @commune/gateway-shared                               |
| postcss                  | 8.5.8       | 8.5.10  | @commune/stylelint-plugin-commune, commune (dev)                                                              |
| postgres                 | 3.4.8       | 3.4.9   | @commune/db, @commune/test-utils                                                                              |
| prettier (dev)           | 3.8.1       | 3.8.3   | commune                                                                                                       |
| react-router-dom         | 7.14.0      | 7.14.1  | @commune/admin, @commune/web                                                                                  |
| sanitize-html            | 2.17.1      | 2.17.3  | @commune/gateway                                                                                              |
| zod-to-json-schema (dev) | 3.25.1      | 3.25.2  | commune                                                                                                       |

### Minor Updates (review changelog first)

| Package                                | Current  | Latest   | Dependents                               |
| -------------------------------------- | -------- | -------- | ---------------------------------------- |
| @aws-sdk/client-s3                     | 3.966.0  | 3.1030.0 | @commune/admin-gateway, @commune/gateway |
| @aws-sdk/s3-request-presigner          | 3.1009.0 | 3.1030.0 | @commune/gateway                         |
| @typescript-eslint/eslint-plugin (dev) | 8.57.0   | 8.58.2   | commune                                  |
| @typescript-eslint/parser (dev)        | 8.57.0   | 8.58.2   | commune                                  |

### Major Updates (breaking changes — plan migrations)

| Package                         | Current | Latest | Notes                                                                                              |
| ------------------------------- | ------- | ------ | -------------------------------------------------------------------------------------------------- |
| typescript (dev)                | 5.9.3   | 6.0.2  | TypeScript 6 — significant breaking changes; affects all packages                                  |
| vite (dev)                      | 7.3.2   | 8.0.8  | Major — review migration guide before upgrading                                                    |
| vitest (dev)                    | 3.2.4   | 4.1.4  | Major API changes — affects all test packages                                                      |
| zod                             | 3.25.76 | 4.3.6  | Major API overhaul; affects @commune/admin-gateway, @commune/cli, @commune/gateway, @commune/utils |
| @hono/zod-validator             | 0.2.2   | 0.7.6  | Major jump; likely requires zod v4 simultaneously                                                  |
| jose                            | 5.10.0  | 6.2.2  | JWT library — review API changes; affects @commune/gateway, @commune/gateway-shared                |
| zustand                         | 4.5.7   | 5.0.12 | Store API changes; affects @commune/web                                                            |
| argon2                          | 0.31.2  | 0.44.0 | Native bindings changed; affects @commune/admin-gateway, @commune/gateway, @commune/test-utils     |
| stylelint                       | 16.26.1 | 17.8.0 | Major — affects @commune/stylelint-plugin-commune and commune (dev)                                |
| eslint-plugin-react-hooks (dev) | 6.1.1   | 7.0.1  | Affects @commune/web                                                                               |
| jsdom (dev)                     | 27.4.0  | 29.0.2 | Test env; affects @commune/web                                                                     |

---

## Dockerfile Base Images

All app Dockerfiles use digest-pinned images.

### node:22.22.0-slim — OUTDATED (patch available)

- Current: `node:22.22.0-slim@sha256:dd9d21971...`
- Latest: `node:22.22.2-slim` (released 2026-04-07)
- Files: `apps/gateway/Dockerfile`, `apps/admin-gateway/Dockerfile`, `apps/web/Dockerfile`, `apps/admin/Dockerfile`, `packages/db/Dockerfile.migrate`

### oven/bun:1.3.11 and oven/bun:1.3.11-slim — OUTDATED (patch available)

- Current: `oven/bun:1.3.11@sha256:0733e503...` / `oven/bun:1.3.11-slim@sha256:478281fd...`
- Latest: `1.3.12` / `1.3.12-slim` (released 2026-04-10)
- Files: `apps/gateway/Dockerfile` (build + runtime stages), `apps/admin-gateway/Dockerfile` (build + runtime stages)

### nginxinc/nginx-unprivileged:1.28-alpine — CURRENT on stable branch

- Current: `nginxinc/nginx-unprivileged:1.28-alpine@sha256:7377697a...`
- Mainline is 1.29 (development); 1.28 is the stable LTS branch — no action needed
- Files: `apps/web/Dockerfile`, `apps/admin/Dockerfile`

### openclaw Dockerfiles — digest refreshes needed

- `debian:bookworm-slim` digest stale: current `sha256:98f4b71d...` → latest `sha256:4724b8cc...` (2026-04-07)
- `node:24-bookworm` digest stale: current `sha256:3a09aa63...` → latest `sha256:80fc9349...` (2026-04-07)
- `node:24-bookworm-slim` digest stale: current `sha256:b4687aef...` → latest `sha256:b506e732...` (2026-04-07)
- `ubuntu:24.04` digest stale: current `sha256:cd1dba65...` → latest `sha256:c4a8d550...` (2026-04-15)

---

## docker-compose Service Images

| Service                | Current    | Latest       | Status                    |
| ---------------------- | ---------- | ------------ | ------------------------- |
| pgvector/pgvector      | 0.8.2-pg18 | 0.8.2-pg18   | UP TO DATE                |
| redis                  | 8-alpine   | 8.6.2-alpine | UP TO DATE (floating tag) |
| livekit/livekit-server | v1.10.1    | v1.10.1      | UP TO DATE                |
| chrislusf/seaweedfs    | 4.19       | 4.20         | OUTDATED                  |
| ollama/ollama          | 0.20.5     | 0.20.7       | OUTDATED                  |

---

## Summary

**Immediate / low-risk (patch npm):** 13 packages ready to bump.

**Review then apply (minor npm):** @aws-sdk packages, @typescript-eslint.

**Plan carefully (major npm):** typescript 5→6, vite 7→8, vitest 3→4, zod 3→4, jose 5→6, zustand 4→5, argon2, stylelint, jsdom.

**Dockerfile patches:** Bump node:22 to 22.22.2-slim and bun to 1.3.12. Refresh stale digests in openclaw Dockerfiles.

**docker-compose:** chrislusf/seaweedfs 4.19→4.20 and ollama/ollama 0.20.5→0.20.7.
