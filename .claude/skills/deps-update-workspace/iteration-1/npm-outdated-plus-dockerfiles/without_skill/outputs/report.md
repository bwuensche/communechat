## npm/pnpm Outdated Packages

`pnpm outdated` output (2026-04-16):

| Package                          | Current  | Latest | Notes           |
| -------------------------------- | -------- | ------ | --------------- |
| postcss                          | 8.5.8    | 8.5.10 | patch           |
| prettier                         | 3.8.1    | 3.8.3  | patch           |
| zod-to-json-schema               | 3.25.1   | 3.25.2 | patch           |
| @typescript-eslint/eslint-plugin | 8.57.0   | 8.58.2 | minor           |
| @typescript-eslint/parser        | 8.57.0   | 8.58.2 | minor           |
| typescript-eslint                | 8.57.0   | 8.58.2 | minor           |
| turbo                            | 2.8.17   | 2.9.6  | minor           |
| @eslint/js                       | 9.39.2   | 10.0.1 | **MAJOR 9→10**  |
| eslint                           | 9.39.2   | 10.2.0 | **MAJOR 9→10**  |
| stylelint                        | 16.26.1  | 17.8.0 | **MAJOR 16→17** |
| @types/node                      | 20.19.28 | 25.6.0 | **MAJOR 20→25** |
| typescript                       | 5.9.3    | 6.0.2  | **MAJOR 5→6**   |

Safe (patch/minor): postcss, prettier, zod-to-json-schema, @typescript-eslint/\* (x3), turbo.
Needs review before upgrade (major): @eslint/js, eslint, stylelint, @types/node, typescript.

---

## Dockerfile Base Images

### Core app Dockerfiles

| Image                                   | Files                                                               | Current             | Status                                                |
| --------------------------------------- | ------------------------------------------------------------------- | ------------------- | ----------------------------------------------------- |
| node:22.22.0-slim                       | apps/web, apps/admin, apps/gateway, apps/admin-gateway, packages/db | sha256:dd9d21971... | Node **22.22.2** now released — tag bump available    |
| oven/bun:1.3.11                         | apps/gateway, apps/admin-gateway                                    | sha256:0733e5032... | **OUTDATED** — bun 1.3.12 released                    |
| oven/bun:1.3.11-slim                    | apps/gateway, apps/admin-gateway                                    | sha256:478281fdd... | **OUTDATED** — bun 1.3.12-slim available              |
| nginxinc/nginx-unprivileged:1.28-alpine | apps/web, apps/admin                                                | sha256:7377697a8... | Current for 1.28; nginx 1.29-alpine available (minor) |

### OpenClaw Dockerfiles

| Image                 | Pinned digest       | Latest digest       | Status       |
| --------------------- | ------------------- | ------------------- | ------------ |
| node:24-bookworm      | sha256:3a09aa635... | sha256:80fc93495... | **OUTDATED** |
| node:24-bookworm-slim | sha256:b4687aef2... | sha256:b506e7321... | **OUTDATED** |
| debian:bookworm-slim  | sha256:98f4b71de... | sha256:4724b8cc5... | **OUTDATED** |
| ubuntu:24.04          | sha256:cd1dba651... | sha256:c4a8d5503... | **OUTDATED** |

---

## Action Items

**Immediate (low risk):**

- Bump `oven/bun` 1.3.11 → 1.3.12 in gateway + admin-gateway Dockerfiles
- Bump `node:22.22.0-slim` → `node:22.22.2-slim` across all 5 core Dockerfiles
- Update stale openclaw digest pins (node:24-bookworm, node:24-bookworm-slim, debian:bookworm-slim, ubuntu:24.04)
- Update patch/minor npm packages: postcss, prettier, zod-to-json-schema, @typescript-eslint/\* (x3), turbo

**Requires review:**

- nginx-unprivileged 1.28 → 1.29 (minor version, verify config compatibility)
- eslint + @eslint/js: 9 → 10 (major)
- stylelint: 16 → 17 (major, check custom plugin)
- @types/node: 20 → 25 (major)
- typescript: 5 → 6 (major)
