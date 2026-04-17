# docker-compose.yml Image Audit Report

**Date**: 2026-04-16
**Source file**: `docker-compose.yml` (repo root)

The file has 5 active service images (the commented-out `gateway` and `admin-gateway` services use local `build:` directives — no external image to audit).

---

## Service Images Status

| Service   | Current Tag                      | Latest Available            | Status     |
| --------- | -------------------------------- | --------------------------- | ---------- |
| postgres  | `pgvector/pgvector:0.8.2-pg18`   | `0.8.2-pg18`                | UP TO DATE |
| redis     | `redis:8-alpine`                 | `8-alpine` (→ 8.6.2-alpine) | UP TO DATE |
| livekit   | `livekit/livekit-server:v1.10.1` | `v1.10.1`                   | UP TO DATE |
| seaweedfs | `chrislusf/seaweedfs:4.19`       | `4.20` (2026-04-14)         | OUTDATED   |
| ollama    | `ollama/ollama:0.20.5`           | `0.20.7` (2026-04-14)       | OUTDATED   |

---

## Findings

**pgvector/pgvector:0.8.2-pg18** — UP TO DATE. `0.8.2` is the latest pgvector release on Docker Hub.

**redis:8-alpine** — UP TO DATE. This is a floating tag that currently resolves to `8.6.2-alpine` (updated 2026-04-16). It will auto-track future Redis 8.x releases. Optionally pin to `redis:8.6.2-alpine` for reproducibility.

**livekit/livekit-server:v1.10.1** — UP TO DATE. `v1.10.1` is the latest stable release (2026-03-30). The `master` tag is newer but not suitable for production use.

**chrislusf/seaweedfs:4.19** — OUTDATED. SeaweedFS `4.20` was released 2026-04-14 (one minor version ahead). Recommended update: `chrislusf/seaweedfs:4.20`.

**ollama/ollama:0.20.5** — OUTDATED. Two patch releases have shipped since `0.20.5`: `0.20.6` (2026-04-12) and `0.20.7` (2026-04-14, current `latest`). Recommended update: `ollama/ollama:0.20.7`.

---

## Recommended Changes to docker-compose.yml

```diff
-    image: chrislusf/seaweedfs:4.19
+    image: chrislusf/seaweedfs:4.20

-    image: ollama/ollama:0.20.5
+    image: ollama/ollama:0.20.7
```

**Summary**: 3 of 5 images are current. 2 need updates: SeaweedFS (4.19 → 4.20) and Ollama (0.20.5 → 0.20.7).
