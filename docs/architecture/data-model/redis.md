# Redis Data Structures

In-memory data managed via Redis for ephemeral state that does not need durable storage.

## Presence (user online status)

```
Key: presence:{userId}
Type: HASH
Fields:
  - status: 'online' | 'idle' | 'dnd' | 'offline'
  - customStatus: string
  - lastSeen: timestamp
TTL: 5 minutes (refreshed on activity)
```

## Voice State

```
Key: voice:{channelId}:participants
Type: HASH
Field: {userId}
Value: JSON { muted, deafened, streaming, joinedAt }
TTL: 1 hour (refreshed on every write; safety net for failed cleanup)
```

## Typing Indicators

```
Key: typing:{channelId}
Type: SORTED SET
Score: timestamp
Member: userId
TTL: Entries older than 10s removed
```

## Rate Limiting

```
Key: ratelimit:{identifier}:{action}
Type: STRING (counter)
TTL: window duration (e.g., 60s)
```

Implementation uses an atomic Lua script (INCR + conditional EXPIRE + TTL in a single round-trip) to eliminate the race condition where a crash between INCR and EXPIRE could leave a counter without a TTL, causing permanent lockout. See `packages/gateway-shared/src/redis.ts`.

## Session Tokens

```
Key: session:{SHA256(refreshToken)}
Type: HASH
Fields:
  - userId: string
  - deviceId: string
  - createdAt: timestamp (preserved across refreshes for absolute timeout)
TTL: 7 days
```

**Security**: Refresh tokens are SHA-256 hashed before use as Redis keys. This prevents token disclosure if Redis is compromised — an attacker with Redis access sees only hashes, not usable tokens.

**Absolute timeout**: Sessions track their original `createdAt` across refresh cycles. After 30 days, the session is rejected regardless of refresh activity (see `ABSOLUTE_SESSION_TTL` in `packages/gateway-shared/src/redis.ts`).

Per-user session set for bulk invalidation (e.g., password change):

```
Key: user_sessions:{userId}
Type: SET
Members: session:{SHA256(refreshToken)}
TTL: 7 days
```
