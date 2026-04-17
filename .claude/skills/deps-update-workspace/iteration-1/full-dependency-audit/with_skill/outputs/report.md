# Dependency Audit Report

_Generated: 2026-04-16_

---

## 1. npm Packages

### Patch / Minor Updates (safe to apply)

| Package                                  | Current       | Latest       | Dependents                                                                                                    |
| ---------------------------------------- | ------------- | ------------ | ------------------------------------------------------------------------------------------------------------- |
| `@hono/node-server`                      | 1.19.13       | **1.19.14**  | @commune/gateway                                                                                              |
| `@types/bun` (dev)                       | 1.3.10        | **1.3.12**   | @commune/admin-gateway, @commune/gateway                                                                      |
| `hono`                                   | 4.12.12       | **4.12.14**  | @commune/admin, @commune/admin-gateway, @commune/cli, @commune/gateway, @commune/gateway-shared, @commune/web |
| `ioredis`                                | 5.10.0        | **5.10.1**   | @commune/test-utils, @commune/utils                                                                           |
| `livekit-server-sdk`                     | 2.15.0        | **2.15.1**   | @commune/gateway                                                                                              |
| `markdown-to-jsx`                        | 9.7.9         | **9.7.15**   | @commune/web                                                                                                  |
| `nanoid`                                 | 5.1.6 / 5.1.7 | **5.1.9**    | @commune/admin-gateway, @commune/gateway, @commune/cli, @commune/gateway-shared                               |
| `postcss`                                | 8.5.8         | **8.5.10**   | @commune/stylelint-plugin-commune, commune (root)                                                             |
| `postgres`                               | 3.4.8         | **3.4.9**    | @commune/db, @commune/test-utils                                                                              |
| `prettier` (dev)                         | 3.8.1         | **3.8.3**    | commune (root)                                                                                                |
| `react-router-dom`                       | 7.14.0        | **7.14.1**   | @commune/admin, @commune/web                                                                                  |
| `sanitize-html`                          | 2.17.1        | **2.17.3**   | @commune/gateway                                                                                              |
| `zod-to-json-schema` (dev)               | 3.25.1        | **3.25.2**   | commune (root)                                                                                                |
| `@typescript-eslint/eslint-plugin` (dev) | 8.57.0        | **8.58.2**   | commune (root)                                                                                                |
| `@aws-sdk/client-s3`                     | 3.966.0       | **3.1030.0** | @commune/admin-gateway, @commune/gateway                                                                      |
| `@aws-sdk/s3-request-presigner`          | 3.1009.0      | **3.1030.0** | @commune/gateway                                                                                              |

### Major Updates (review breaking changes before applying)

| Package                           | Current | Latest     | Notes                                              |
| --------------------------------- | ------- | ---------- | -------------------------------------------------- |
| `eslint-plugin-react-hooks` (dev) | 6.1.1   | **7.0.1**  | Major bump                                         |
| `jose`                            | 5.10.0  | **6.2.2**  | JWT/JWS API changes likely                         |
| `jsdom` (dev)                     | 27.4.0  | **29.0.2** | Major bump                                         |
| `stylelint`                       | 16.26.1 | **17.8.0** | Major bump                                         |
| `typescript` (dev)                | 5.9.3   | **6.0.2**  | Significant breaking changes; affects all packages |
| `vite` (dev)                      | 7.3.2   | **8.0.8**  | Major bump                                         |
| `vitest` (dev)                    | 3.2.4   | **4.1.4**  | Major API changes — affects all test packages      |
| `zod`                             | 3.25.76 | **4.3.6**  | Significant API changes in Zod 4                   |
| `zustand`                         | 4.5.7   | **5.0.12** | Store API changes; affects @commune/web            |
| `@hono/zod-validator`             | 0.2.2   | **0.7.6**  | Large version jump; requires zod v4                |
| `argon2`                          | 0.31.2  | **0.44.0** | Native bindings changed                            |

---

## 2. Dockerfile Base Images

All Dockerfiles use digest-pinned images (`image:tag@sha256:...`).

### apps/ and packages/ Dockerfiles

| Image                                     | Current Tag      | Status                                |
| ----------------------------------------- | ---------------- | ------------------------------------- |
| `node:22.22.0-slim`                       | sha256:dd9d21... | **Outdated** — 22.22.2-slim available |
| `oven/bun:1.3.11`                         | sha256:073350... | **Outdated** — 1.3.12 available       |
| `oven/bun:1.3.11-slim`                    | sha256:478281... | **Outdated** — 1.3.12-slim available  |
| `nginxinc/nginx-unprivileged:1.28-alpine` | sha256:737769... | Current (1.28 = stable LTS)           |

Affected files:

- `apps/gateway/Dockerfile` — node:22.22.0-slim, oven/bun:1.3.11, oven/bun:1.3.11-slim
- `apps/admin-gateway/Dockerfile` — node:22.22.0-slim, oven/bun:1.3.11, oven/bun:1.3.11-slim
- `apps/web/Dockerfile` — node:22.22.0-slim, nginxinc/nginx-unprivileged:1.28-alpine
- `apps/admin/Dockerfile` — node:22.22.0-slim, nginxinc/nginx-unprivileged:1.28-alpine
- `packages/db/Dockerfile.migrate` — node:22.22.0-slim

### openclaw/ Dockerfiles — stale digests

| Image                   | Status                                       |
| ----------------------- | -------------------------------------------- |
| `debian:bookworm-slim`  | Digest stale → sha256:4724b8... (2026-04-07) |
| `node:24-bookworm`      | Digest stale → sha256:80fc93... (2026-04-07) |
| `node:24-bookworm-slim` | Digest stale → sha256:b506e7... (2026-04-07) |
| `ubuntu:24.04`          | Digest stale → sha256:c4a8d5... (2026-04-15) |

---

## 3. docker-compose Service Images

| Service              | Current Image                         | Latest       | Status               |
| -------------------- | ------------------------------------- | ------------ | -------------------- |
| postgres             | `pgvector/pgvector:0.8.2-pg18`        | 0.8.2-pg18   | Up to date           |
| redis                | `redis:8-alpine`                      | 8.6.2-alpine | Floating tag (OK)    |
| livekit              | `livekit/livekit-server:v1.10.1`      | v1.10.1      | Up to date           |
| seaweedfs            | `chrislusf/seaweedfs:4.19`            | **4.20**     | Outdated             |
| ollama               | `ollama/ollama:0.20.5`                | **0.20.7**   | Outdated             |
| traefik              | `traefik:v3.6`                        | **v3.6.13**  | Outdated (prod only) |
| docker-socket-proxy  | `tecnativa/docker-socket-proxy:0.4.2` | 0.4.2        | Up to date           |
| traefik-certs-dumper | `ldez/traefik-certs-dumper:v2.11.0`   | v2.11.0      | Up to date           |

---

## 4. Summary

| Priority | Item                                  | Action                                      |
| -------- | ------------------------------------- | ------------------------------------------- |
| High     | `sanitize-html` 2.17.1 → 2.17.3       | Security-adjacent — update promptly         |
| High     | openclaw Dockerfile digest refreshes  | Re-pin all 4 digest hashes                  |
| Medium   | node:22.22.0-slim → node:22.22.2-slim | Bump in 5 Dockerfiles                       |
| Medium   | oven/bun:1.3.11 → 1.3.12              | Bump in gateway + admin-gateway Dockerfiles |
| Medium   | chrislusf/seaweedfs 4.19 → 4.20       | docker-compose.yml + prod                   |
| Medium   | ollama/ollama 0.20.5 → 0.20.7         | docker-compose.yml + prod                   |
| Low      | traefik v3.6 → v3.6.13                | Pin to full patch version                   |

**Batch-safe npm patches:** `@hono/node-server`, `@types/bun`, `hono`, `ioredis`, `livekit-server-sdk`, `markdown-to-jsx`, `nanoid`, `postcss`, `postgres`, `prettier`, `react-router-dom`, `sanitize-html`, `zod-to-json-schema`, `@typescript-eslint/eslint-plugin`, `@aws-sdk/*`

**Major npm (review one at a time):** typescript 5→6, zod 3→4, jose 5→6, vite 7→8, vitest 3→4, zustand 4→5, stylelint 16→17, argon2, @hono/zod-validator
