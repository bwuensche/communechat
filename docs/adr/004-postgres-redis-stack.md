# ADR-004: PostgreSQL + Redis Stack

## Status

Accepted

## Context

We need data storage for:

1. **Persistent data**: Users, servers, messages, roles (ACID required)
2. **Real-time data**: Presence, typing indicators, voice state (ephemeral)
3. **Pub/sub**: Message delivery, event distribution (low latency)
4. **Caching**: Reduce database load (session, permission lookups)

## Decision

Use **PostgreSQL** for persistent data and **Redis** for real-time operations.

| Use Case              | Technology         | Rationale                    |
| --------------------- | ------------------ | ---------------------------- |
| Users, servers, roles | PostgreSQL         | Relational data, ACID        |
| Messages              | PostgreSQL         | Need joins, full-text search |
| Presence              | Redis (HASH + TTL) | Ephemeral, auto-expire       |
| Typing indicators     | Redis (SORTED SET) | Short-lived, ordered         |
| Voice state           | Redis (HASH)       | Real-time, ephemeral         |
| Pub/sub               | Redis              | Built-in, low latency        |
| Session cache         | Redis              | Fast lookup, TTL             |

## Consequences

### Positive

- **PostgreSQL reliability**: ACID transactions for critical data
- **PostgreSQL features**: JSONB for flexible data, full-text search built-in
- **Redis speed**: Sub-millisecond operations for real-time features
- **Redis pub/sub**: Native support for message distribution
- **Mature ecosystem**: Both have excellent tooling and documentation

### Negative

- **Two systems**: Need to manage both PostgreSQL and Redis
- **Data consistency**: Real-time Redis data and PostgreSQL can diverge
- **Redis persistence**: Not suitable for data that must survive restarts

### Neutral

- Standard stack, easy to find developers with experience
- Clear separation of concerns (persistent vs ephemeral)

## Data Flow

```
┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│   Gateway    │────▶│    Redis     │────▶│  Subscribers │
│  (publish)   │     │   Pub/Sub    │     │  (Gateway)   │
└──────────────┘     └──────────────┘     └──────────────┘
       │
       │ Write
       ▼
┌──────────────┐
│  PostgreSQL  │
│  (persist)   │
└──────────────┘
```

## Alternatives Considered

### MongoDB

- Pros: Flexible schema, built-in pub/sub (Change Streams)
- Cons: Weaker consistency guarantees, no real joins
- Why rejected: Need relational queries for roles/permissions

### ScyllaDB (Cassandra-compatible)

- Pros: High write throughput, designed for time-series data
- Cons: Complex operations, eventual consistency
- Why rejected: Overkill for MVP scale, PostgreSQL sufficient

### CockroachDB

- Pros: Distributed PostgreSQL, multi-region native
- Cons: Higher operational complexity, cost
- Why rejected: Single-region sufficient for MVP

### Kafka instead of Redis Pub/Sub

- Pros: Persistent message log, replay capability
- Cons: Higher complexity, latency
- Why rejected: Don't need persistence for real-time events

## Scaling Path

1. **MVP**: Single PostgreSQL, single Redis
2. **Growth**: PostgreSQL read replicas, Redis Cluster
3. **Scale**: Message partitioning by server_id, consider TimescaleDB for message archive

## References

- [PostgreSQL Documentation](https://www.postgresql.org/docs/)
- [Redis Data Types](https://redis.io/docs/data-types/)
- [Drizzle ORM](https://orm.drizzle.team/)
