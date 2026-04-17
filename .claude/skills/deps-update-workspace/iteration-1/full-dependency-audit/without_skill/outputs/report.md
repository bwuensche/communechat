## Dependency Update Report — 2026-04-16

### npm Packages

`pnpm outdated --recursive` found **29 packages with available updates** across all workspaces.

#### Patch Updates (14 — safe to apply now)

| Package                  | Current     | Latest  | Workspaces                                                                                                    |
| ------------------------ | ----------- | ------- | ------------------------------------------------------------------------------------------------------------- |
| @hono/node-server        | 1.19.13     | 1.19.14 | @commune/gateway                                                                                              |
| @types/bun (dev)         | 1.3.10      | 1.3.12  | @commune/admin-gateway, @commune/gateway                                                                      |
| hono                     | 4.12.12     | 4.12.14 | @commune/admin, @commune/admin-gateway, @commune/cli, @commune/gateway, @commune/gateway-shared, @commune/web |
| ioredis                  | 5.10.0      | 5.10.1  | @commune/test-utils, @commune/utils                                                                           |
| livekit-server-sdk       | 2.15.0      | 2.15.1  | @commune/gateway                                                                                              |
| markdown-to-jsx          | 9.7.9       | 9.7.15  | @commune/web                                                                                                  |
| nanoid                   | 5.1.6/5.1.7 | 5.1.9   | @commune/admin-gateway, @commune/gateway, @commune/cli, @commune/gateway-shared                               |
| postcss                  | 8.5.8       | 8.5.10  | @commune/stylelint-plugin-commune, commune root                                                               |
| postgres                 | 3.4.8       | 3.4.9   | @commune/db, @commune/test-utils                                                                              |
| prettier (dev)           | 3.8.1       | 3.8.3   | commune root                                                                                                  |
| react-router-dom         | 7.14.0      | 7.14.1  | @commune/admin, @commune/web                                                                                  |
| sanitize-html            | 2.17.1      | 2.17.3  | @commune/gateway                                                                                              |
| zod-to-json-schema (dev) | 3.25.1      | 3.25.2  | commune root                                                                                                  |

#### Minor Updates (4 — safe with spot-check)

| Package                                | Current  | Latest   | Notes                    |
| -------------------------------------- | -------- | -------- | ------------------------ |
| @aws-sdk/client-s3                     | 3.966.0  | 3.1030.0 | ~64 minor versions ahead |
| @aws-sdk/s3-request-presigner          | 3.1009.0 | 3.1030.0 |                          |
| @typescript-eslint/eslint-plugin (dev) | 8.57.0   | 8.58.2   |                          |
| @typescript-eslint/parser (dev)        | 8.57.0   | 8.58.2   |                          |

#### Major Updates (14 — require planning)

| Package                         | Current  | Latest | Key risk                       |
| ------------------------------- | -------- | ------ | ------------------------------ |
| typescript (dev)                | 5.9.3    | 6.0.2  | Affects ALL workspaces         |
| vite (dev)                      | 7.3.2    | 8.0.8  | Must upgrade with vitest 4     |
| vitest (dev)                    | 3.2.4    | 4.1.4  | Requires Vite 8                |
| @vitejs/plugin-react (dev)      | 5.2.0    | 6.0.1  | Requires Vite 8                |
| zod                             | 3.25.76  | 4.3.6  | Redesigned API                 |
| jose                            | 5.10.0   | 6.2.2  | JWT auth library               |
| @hono/zod-validator             | 0.2.2    | 0.7.6  | Registration API changed       |
| zustand                         | 4.5.7    | 5.0.12 | @commune/web                   |
| argon2                          | 0.31.2   | 0.44.0 | Native addon — test Bun compat |
| eslint (dev)                    | 9.39.2   | 10.2.0 | Flat config mandatory          |
| eslint-plugin-react-hooks (dev) | 6.1.1    | 7.0.1  | @commune/web                   |
| stylelint / (dev)               | 16.26.1  | 17.8.0 | Plugin API changes             |
| jsdom (dev)                     | 27.4.0   | 29.0.2 | Test-only                      |
| @types/node (dev)               | 20.19.28 | 25.6.0 | Node 20 → 25 types             |

---

### Dockerfile Base Images

| Image                                   | Current                         | Latest           | Status       | Used in                        |
| --------------------------------------- | ------------------------------- | ---------------- | ------------ | ------------------------------ |
| node:22.22.0-slim                       | 22.22.0 + sha256:dd9d219...     | **22.22.2-slim** | Patch update | 5 Dockerfiles                  |
| oven/bun:1.3.11                         | 1.3.11 + sha256:0733e50...      | **1.3.12**       | Patch update | gateway, admin-gateway         |
| oven/bun:1.3.11-slim                    | 1.3.11-slim + sha256:478281f... | **1.3.12-slim**  | Patch update | gateway, admin-gateway runtime |
| nginxinc/nginx-unprivileged:1.28-alpine | 1.28-alpine + sha256:7377697... | **1.29-alpine**  | Minor update | web, admin                     |

---

### docker-compose Service Images

| Image                         | Pinned              | Latest           | Status               | Files      |
| ----------------------------- | ------------------- | ---------------- | -------------------- | ---------- |
| pgvector/pgvector             | 0.8.2-pg18          | 0.8.2-pg18       | Current              | dev + prod |
| redis                         | 8-alpine (floating) | 8-alpine → 8.6.2 | Current              | dev + prod |
| livekit/livekit-server        | v1.10.1             | v1.10.1          | Current              | dev + prod |
| chrislusf/seaweedfs           | **4.19**            | **4.20**         | **Update available** | dev + prod |
| ollama/ollama                 | **0.20.5**          | **0.20.7**       | **Update available** | dev + prod |
| tecnativa/docker-socket-proxy | 0.4.2               | 0.4.2            | Current              | prod       |
| traefik                       | v3.6 (floating)     | v3.6.13          | Current (floating)   | prod       |
| ldez/traefik-certs-dumper     | v2.11.0             | v2.11.0          | Current              | prod       |

---

### Summary

| Scope                            | Count       |
| -------------------------------- | ----------- |
| npm patches (safe now)           | 14 packages |
| npm minor (safe)                 | 4 packages  |
| npm major (plan first)           | 14 packages |
| Dockerfile updates (patch/minor) | 4 images    |
| docker-compose updates           | 2 images    |
