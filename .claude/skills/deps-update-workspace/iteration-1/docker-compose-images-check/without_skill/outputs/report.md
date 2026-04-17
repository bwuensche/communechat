## Docker Compose Image Audit

**File**: `docker-compose.yml`
**Date**: 2026-04-16

### All 5 Active Service Images

| Service   | Current Image & Tag              | Latest Available | Status                       |
| --------- | -------------------------------- | ---------------- | ---------------------------- |
| postgres  | `pgvector/pgvector:0.8.2-pg18`   | `0.8.2-pg18`     | Up to date                   |
| redis     | `redis:8-alpine`                 | `8.6.2-alpine`   | Floating tag — needs pinning |
| livekit   | `livekit/livekit-server:v1.10.1` | `v1.10.1`        | Up to date                   |
| seaweedfs | `chrislusf/seaweedfs:4.19`       | `4.20`           | Outdated                     |
| ollama    | `ollama/ollama:0.20.5`           | `0.20.7`         | Outdated                     |

### Findings

**pgvector/pgvector:0.8.2-pg18** — Current. Latest published release on Docker Hub is `0.8.2-pg18`. No update needed.

**redis:8-alpine** — This is a floating/mutable tag that tracks whatever Redis 8.x happens to be latest at pull time. As of today, the latest pinned release is `8.6.2-alpine`. Recommend pinning to `redis:8.6.2-alpine` for reproducibility.

**livekit/livekit-server:v1.10.1** — Current. Pushed 17 days ago, no newer stable tag exists.

**chrislusf/seaweedfs:4.19** — Outdated. `4.20` was published 2 days ago.

**ollama/ollama:0.20.5** — Outdated. Two patch releases behind. `0.20.6` was pushed 3 days ago, `0.20.7` (current `latest`) was pushed 2 days ago.

### Recommended `docker-compose.yml` Changes

```diff
-    image: redis:8-alpine
+    image: redis:8.6.2-alpine

-    image: chrislusf/seaweedfs:4.19
+    image: chrislusf/seaweedfs:4.20

-    image: ollama/ollama:0.20.5
+    image: ollama/ollama:0.20.7
```
