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
Key: ratelimit:{userId}:{action}
Type: STRING (counter)
TTL: window duration (e.g., 60s)
```

## Session Tokens

```
Key: session:{refreshToken}
Type: HASH
Fields:
  - userId: string
  - deviceId: string
  - createdAt: timestamp
TTL: 7 days
```
