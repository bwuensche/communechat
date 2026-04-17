---
name: deps-update
description: Audit all dependency versions across the monorepo and report what's outdated. Covers npm/pnpm packages (all workspaces), Dockerfile base images (FROM lines with digest pinning), and docker-compose.yml service images. Use this skill whenever the user asks about dependency updates, wants to bump packages, check if deps are current, upgrade Docker images, audit versions, or see what needs updating. Triggers for phrases like "check deps", "outdated packages", "update dependencies", "bump versions", "are we up to date?", "check Docker images", "what needs upgrading", "dependency audit", "version check".
---

# Dependency Update Auditor

Audits all versioned dependencies in the Commune monorepo and produces a clear update report. Three scopes: npm packages, Dockerfile base images, and docker-compose service images.

## Scope in This Repo

- **npm packages** — pnpm workspaces: `apps/*/`, `packages/*/`, `tools/*/`, root `package.json`
- **Dockerfiles** — `FROM` lines in all `apps/*/Dockerfile`, `packages/*/Dockerfile*`, `openclaw/Dockerfile*`, etc.
- **docker-compose** — `image:` entries in `docker-compose.yml`, `infrastructure/docker/docker-compose.prod.yml`, `openclaw/docker-compose.yml`

---

## Step 1: Check npm/pnpm Packages

Run from the repo root:

```bash
pnpm outdated --recursive 2>&1
```

If that fails (older pnpm), try:

```bash
pnpm outdated 2>&1
```

Parse the table output. Each row shows: package name, current version, wanted (highest semver-compatible), latest (absolute latest), workspace location, and whether it's a direct/dev dependency.

---

## Step 2: Find All Docker Image References

### Dockerfiles

```bash
find . -name "Dockerfile*" -not -path "*/node_modules/*" -not -name "*.dockerignore" | sort
```

For each Dockerfile, extract `FROM` lines. The pattern is:

```
FROM [--platform=...] <image>[:<tag>][@sha256:<digest>] [AS <stage>]
```

- Skip `FROM scratch` and `FROM $ARG_NAME` (ARG-parameterized stages)
- Where the same image appears multiple times (multi-stage), note all files

### docker-compose files

```bash
find . -name "docker-compose*.yml" -not -path "*/node_modules/*" | sort
```

Extract all `image:` values.

---

## Step 3: Check Docker Image Currency

For each unique image reference, check whether a newer version exists.

### Docker Hub API (works without Docker daemon)

For official library images (e.g., `redis`, `node`):

```
GET https://hub.docker.com/v2/repositories/library/{name}/tags?page_size=50&ordering=last_updated&name={tag-prefix}
```

For user/org images (e.g., `oven/bun`, `pgvector/pgvector`, `livekit/livekit-server`):

```
GET https://hub.docker.com/v2/repositories/{org}/{name}/tags?page_size=50&ordering=last_updated&name={tag-prefix}
```

Use the WebFetch tool or `curl -s` for these requests. No auth required for public images.

### Version matching strategy

| Pinning style    | Example                           | What to check                                                                   |
| ---------------- | --------------------------------- | ------------------------------------------------------------------------------- |
| Version + digest | `node:22.22.0-slim@sha256:dd9...` | Find higher `22.x.x-slim` tags; also check if digest for `22.22.0-slim` changed |
| Version only     | `livekit/livekit-server:v1.10.1`  | Find higher `v1.x.x` tags                                                       |
| Floating major   | `redis:8-alpine`                  | Note it's a floating tag; check if major `9` exists                             |
| `latest`         | `image:latest`                    | Report as unversioned; recommend pinning                                        |

For version-numbered tags, look for newer patch/minor/major versions **with the same variant suffix** (e.g., `-slim`, `-alpine`, `-bookworm`).

For digest-pinned images: if the tag version is already at the latest, additionally check if the remote digest still matches the pinned one (image may have been rebuilt without a version bump).

### If Docker Hub API is unavailable

Report what's currently pinned and provide the manual check command:

```bash
docker manifest inspect {image}:{tag} 2>/dev/null | python3 -m json.tool | grep digest
```

---

## Step 4: Generate the Report

```markdown
## Dependency Update Report — {YYYY-MM-DD}

### npm Packages

{If none outdated}: All packages are up to date.

{If outdated}:
| Package | Workspace | Current | Wanted | Latest | Kind |
|---------|-----------|---------|--------|--------|------|
| vitest | root | 2.1.0 | 2.1.3 | 3.0.0 | patch/major |
...

**{N} packages with updates** ({X} patches, {Y} minor, {Z} major)

### Dockerfile Base Images

| Image                       | Tag          | Pinned Digest  | Remote Status             | Used In                                      |
| --------------------------- | ------------ | -------------- | ------------------------- | -------------------------------------------- |
| node                        | 22.22.0-slim | @sha256:dd9... | Latest 22.x: 22.13.1-slim | apps/gateway/Dockerfile, apps/web/Dockerfile |
| oven/bun                    | 1.3.11       | @sha256:073... | Latest 1.x: 1.3.12        | apps/gateway/Dockerfile                      |
| nginxinc/nginx-unprivileged | 1.28-alpine  | @sha256:737... | Current                   | apps/web/Dockerfile                          |

### docker-compose Service Images

| Image                  | Current    | Latest in Series    | Status           | File               |
| ---------------------- | ---------- | ------------------- | ---------------- | ------------------ |
| pgvector/pgvector      | 0.8.2-pg18 | 0.8.2-pg18          | Current          | docker-compose.yml |
| redis                  | 8-alpine   | 8-alpine (floating) | OK               | docker-compose.yml |
| livekit/livekit-server | v1.10.1    | v1.10.3             | Update available | docker-compose.yml |
| ollama/ollama          | 0.20.5     | 0.21.0              | Update available | docker-compose.yml |

### Summary

- npm: {N} packages have updates ({X} safe / {Y} major)
- Dockerfiles: {N} base images with updates
- docker-compose: {N} images with updates

### Recommended Actions

1. Run `pnpm update --recursive` for safe patch/minor npm updates
2. Update livekit/livekit-server to v1.10.3 in docker-compose.yml
3. Review changelog before updating {major-bump-packages}
```

---

## Step 5: Apply Updates (only if user confirms)

Only apply when the user says "yes", "apply them", "update them", "do it", or passes `--apply`.

### npm

Safe patch + minor updates:

```bash
pnpm update --recursive
```

A specific package to latest (use with care for majors):

```bash
pnpm update {package}@latest --recursive
```

### Dockerfiles

Use the Edit tool to update `FROM` lines. For digest-pinned images, update **both** the version tag and the `@sha256:` digest. Always show the old → new before applying.

Example change:

```
# Before
FROM oven/bun:1.3.11@sha256:0733e50... AS build

# After
FROM oven/bun:1.3.12@sha256:<new-digest> AS build
```

To get the new digest for a tag:

```bash
docker manifest inspect oven/bun:1.3.12 2>/dev/null | python3 -c "import json,sys; d=json.load(sys.stdin); print(next(m['digest'] for m in d.get('manifests',[]) if m.get('platform',{}).get('architecture')=='amd64'))"
```

### docker-compose

Use the Edit tool to update `image:` lines. One line at a time, verifying the change looks right.

---

## Safety Notes

- **Always show the full report before applying any changes** — let the user review first
- **Major npm version bumps** may have breaking changes — recommend reading the changelog before updating
- **Docker major version bumps** (e.g., `redis:8` → `redis:9`) may require config changes — warn the user
- **Digest updates** (same tag, different digest) are generally safe security/patch updates
- If `pnpm outdated` shows nothing but packages seem old, run `pnpm install` first to ensure lockfile is current
