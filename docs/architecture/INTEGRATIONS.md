# External Integrations

Configuration and usage of external services.

## PostgreSQL

### Connection

```typescript
// packages/db/src/client.ts
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

const connectionString = process.env.DATABASE_URL;
const sql = postgres(connectionString, { max: 20 });
export const db = drizzle(sql);
```

### Environment Variables

```bash
DATABASE_URL=postgres://commune:commune@localhost:5432/commune
```

### Docker (Development)

```yaml
# docker-compose.yml
postgres:
  image: postgres:16-alpine
  environment:
    POSTGRES_USER: commune
    POSTGRES_PASSWORD: commune
    POSTGRES_DB: commune
  ports:
    - "5433:5432"
  volumes:
    - postgres_data:/var/lib/postgresql/data
```

---

## Redis

**Current Status:** Session storage and rate limiting only. Pub/Sub messaging is planned for F004.

### Connection

```typescript
// packages/utils/src/redis.ts
import { Redis } from "ioredis";

// Lazy-initialized singleton with retry strategy
let redis: Redis | null = null;
export function getRedis(): Redis {
  if (!redis) {
    redis = new Redis(process.env.REDIS_URL, {
      retryStrategy: (times) => Math.min(times * 50, 2000),
    });
  }
  return redis;
}

// Pub/Sub connections (🚧 Planned - F004)
// export const redisSub = new Redis(process.env.REDIS_URL);
// export const redisPub = new Redis(process.env.REDIS_URL);
```

### Environment Variables

```bash
REDIS_URL=redis://localhost:6379
```

### Docker (Development)

```yaml
# docker-compose.yml
redis:
  image: redis:7-alpine
  ports:
    - "6379:6379"
  volumes:
    - redis_data:/data
```

### Usage Patterns

```typescript
// ✅ Currently Implemented: Session Storage
// apps/gateway/src/lib/redis.ts
const SESSION_TTL = 60 * 60 * 24 * 7; // 7 days
await redis.setex(
  `session:${refreshToken}`,
  SESSION_TTL,
  JSON.stringify(sessionData),
);

// ✅ Currently Implemented: Rate Limiting
// apps/gateway/src/lib/redis.ts
const count = await redis.incr(`ratelimit:login:${ip}`);
if (count === 1) {
  await redis.expire(`ratelimit:login:${ip}`, 900); // 15 min window
}

// 🚧 Planned - F004: Pub/Sub for Real-time Messaging
// await redisPub.publish(`server:${serverId}:messages`, JSON.stringify(event));
// redisSub.subscribe(`server:${serverId}:messages`);

// 🚧 Planned: User Caching
// await redis.setex(`user:${userId}`, 3600, JSON.stringify(user));
```

---

## LiveKit (🚧 Planned - F006/F007)

**Current Status:** Docker setup exists. Rust service is a skeleton with no implementation.

### Overview

LiveKit is our WebRTC SFU (Selective Forwarding Unit) for voice, video, and screen share.

### Server Setup

```yaml
# docker-compose.yml
livekit:
  image: livekit/livekit-server:latest
  command: --config /etc/livekit.yaml
  ports:
    - "7880:7880" # HTTP API
    - "7881:7881" # RTC (WebRTC)
    - "7882:7882" # TURN/UDP
  volumes:
    - ./tools/docker/livekit.yaml:/etc/livekit.yaml
```

```yaml
# tools/docker/livekit.yaml
port: 7880
rtc:
  port_range_start: 50000
  port_range_end: 60000
  use_external_ip: false
keys:
  devkey: secret # API key: secret pair
```

### Server SDK (Rust)

```rust
// services/media/src/livekit/client.rs
use livekit_api::services::room::RoomServiceClient;
use livekit_api::access_token::{AccessToken, VideoGrants};

pub struct LiveKitClient {
    room_service: RoomServiceClient,
    api_key: String,
    api_secret: String,
}

impl LiveKitClient {
    pub fn generate_token(&self, room: &str, identity: &str) -> Result<String, Error> {
        let grants = VideoGrants {
            room: Some(room.to_string()),
            room_join: true,
            can_publish: true,
            can_subscribe: true,
            ..Default::default()
        };

        let token = AccessToken::new(&self.api_key, &self.api_secret)?
            .with_identity(identity)
            .with_grants(grants)
            .to_jwt()?;

        Ok(token)
    }
}
```

### Client SDK (TypeScript)

```typescript
// apps/web/src/services/voice.ts
import { Room, RoomEvent, Track } from "livekit-client";

export class VoiceClient {
  private room: Room;

  async connect(token: string, url: string) {
    this.room = new Room();

    this.room.on(
      RoomEvent.TrackSubscribed,
      (track, publication, participant) => {
        if (track.kind === Track.Kind.Audio) {
          const audio = track.attach();
          document.body.appendChild(audio);
        }
      },
    );

    await this.room.connect(url, token);
  }

  async enableMicrophone() {
    await this.room.localParticipant.setMicrophoneEnabled(true);
  }

  async startScreenShare() {
    await this.room.localParticipant.setScreenShareEnabled(true);
  }
}
```

### Environment Variables

```bash
LIVEKIT_URL=ws://localhost:7880
LIVEKIT_API_KEY=devkey
LIVEKIT_API_SECRET=secret
```

---

## S3 / SeaweedFS (File Storage)

### Development (SeaweedFS)

```yaml
# docker-compose.yml
seaweedfs:
  image: chrislusf/seaweedfs:latest
  container_name: commune-seaweedfs
  command: "server -s3 -dir=/data -master.volumeSizeLimitMB=1024"
  ports:
    - "8333:8333" # S3 API
    - "9333:9333" # Master UI
  volumes:
    - seaweedfs_data:/data
```

**Setup Required:** After starting SeaweedFS for the first time, run:

```bash
bash tools/scripts/setup-seaweedfs.sh
```

This creates the required S3 buckets:

- `commune-files` - File attachments (images, PDFs, documents)
- `commune-avatars` - Server icons and user avatars

The script is idempotent and safe to run multiple times.

### Client

```typescript
// packages/utils/src/storage.ts
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

export const s3 = new S3Client({
  endpoint: process.env.S3_ENDPOINT,
  region: "us-east-1",
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY!,
    secretAccessKey: process.env.S3_SECRET_KEY!,
  },
  forcePathStyle: true, // Required for SeaweedFS
});

export async function uploadFile(bucket: string, key: string, body: Buffer) {
  await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body }));
}

// Presigned URL pattern for file downloads
export async function getPresignedUrl(bucket: string, key: string) {
  const command = new GetObjectCommand({ Bucket: bucket, Key: key });
  return getSignedUrl(s3, command, { expiresIn: 3600 });
}
```

> **Note:** Avatars and server icons are served through a gateway proxy route
> (e.g., `/api/v1/servers/:serverId/icon`) that streams the file from S3 and
> sets `Cache-Control` headers. These do not use presigned URLs, so clients
> can cache them normally without expiration concerns.

### Environment Variables

```bash
S3_ENDPOINT=http://localhost:8333
S3_ACCESS_KEY=commune
S3_SECRET_KEY=commune123
S3_BUCKET_FILES=commune-files
S3_BUCKET_AVATARS=commune-avatars
```

## Ollama (F041: Vector Search)

### Overview

Ollama serves the `nomic-embed-text` embedding model for semantic search. It runs as a Docker service alongside PostgreSQL (with pgvector extension).

### Docker (Development)

```yaml
# docker-compose.yml
ollama:
  image: ollama/ollama:latest
  container_name: commune-ollama
  ports:
    - "11434:11434"
  volumes:
    - ollama_data:/root/.ollama
  healthcheck:
    test: ["CMD", "curl", "-f", "http://localhost:11434/api/tags"]
    interval: 10s
    timeout: 5s
    retries: 5
```

### Setup

After starting Ollama, pull the embedding model:

```bash
docker exec commune-ollama ollama pull nomic-embed-text
```

### Client

```typescript
// apps/gateway/src/modules/embeddings/embedding-client.ts
const response = await fetch(`${OLLAMA_URL}/api/embed`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    model: "nomic-embed-text",
    input: ["text to embed"],
  }),
});
// Returns: { embeddings: number[][] }
```

### Environment Variables

```bash
OLLAMA_URL=http://localhost:11434     # Docker: http://ollama:11434
EMBEDDING_MODEL=nomic-embed-text
EMBEDDING_DIMENSIONS=768
VECTOR_SEARCH_ENABLED=false           # Enable after pulling model
```

### pgvector Extension

The PostgreSQL image was changed from `postgres:18-alpine` to `pgvector/pgvector:0.8.2-pg18` to include the pgvector extension. Migration 0039 creates the extension and `embeddings` table with an HNSW index for cosine similarity search.

---

## Complete docker-compose.yml

```yaml
version: "3.8"

services:
  postgres:
    image: pgvector/pgvector:0.8.2-pg18
    environment:
      POSTGRES_USER: commune
      POSTGRES_PASSWORD: commune
      POSTGRES_DB: commune
    ports:
      - "5433:5432"
    volumes:
      - postgres_data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U commune"]
      interval: 5s
      timeout: 5s
      retries: 5

  redis:
    image: redis:7-alpine
    ports:
      - "6379:6379"
    volumes:
      - redis_data:/data
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      timeout: 5s
      retries: 5

  livekit:
    image: livekit/livekit-server:latest
    command: --config /etc/livekit.yaml --dev
    ports:
      - "7880:7880"
      - "7881:7881"
    volumes:
      - ./tools/docker/livekit.yaml:/etc/livekit.yaml

  seaweedfs:
    image: chrislusf/seaweedfs:latest
    container_name: commune-seaweedfs
    command: "server -s3 -dir=/data -master.volumeSizeLimitMB=1024"
    ports:
      - "8333:8333"
      - "9333:9333"
    volumes:
      - seaweedfs_data:/data

  ollama:
    image: ollama/ollama:latest
    container_name: commune-ollama
    ports:
      - "11434:11434"
    volumes:
      - ollama_data:/root/.ollama
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:11434/api/tags"]
      interval: 10s
      timeout: 5s
      retries: 5

volumes:
  postgres_data:
  redis_data:
  seaweedfs_data:
  ollama_data:
```
