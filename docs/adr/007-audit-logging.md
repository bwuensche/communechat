# ADR-007: Audit Logging System

## Status

Accepted

## Context

Server administrators need visibility into administrative actions performed on their servers. This includes:

- Role management (create, update, delete)
- Member management (role assignments, kicks, bans)
- Channel operations (create, update, delete)
- Server settings changes
- Permission modifications

Without audit logs, administrators cannot:

- Investigate security incidents
- Track who made specific changes
- Hold moderators accountable
- Troubleshoot configuration issues

Discord and other platforms provide similar functionality as a core administrative feature.

## Decision

Implement a dedicated audit logging system (F017) with the following design choices:

### 1. Synchronous Logging in Transaction

Audit logs are created synchronously within the same transaction as the action being audited.

**Rationale:**

- Guarantees audit log exists if action succeeded
- No risk of losing audit records due to queue failures
- Simpler implementation without message queue
- Acceptable latency impact (<10ms per audit log)

### 2. JSONB for Change Tracking

Use JSONB columns for `changes` and `metadata` fields to store structured data.

```sql
changes JSONB,  -- { before?: {...}, after?: {...} }
metadata JSONB  -- { ip?: string, userAgent?: string, extra?: {...} }
```

**Rationale:**

- Flexible schema for different action types
- Before/after snapshots enable diff visualization
- No schema migrations needed for new action types
- PostgreSQL JSONB is well-indexed and queryable

### 3. Separate Audit Service

Audit logging is implemented as a dedicated service module (`audit-service.ts`) rather than embedded in each service.

**Rationale:**

- Single point for audit log creation and retrieval
- Consistent permission checking (VIEW_AUDIT_LOG)
- Reusable change capture helpers (captureRoleChanges, etc.)
- Easier to add new action types

### 4. 90-Day Default Retention

Audit logs are automatically cleaned up after 90 days via a daily background job.

**Rationale:**

- Prevents unbounded storage growth
- Sufficient for typical administrative investigations
- Configurable via environment variable if needed
- Soft delete not used (audit logs are append-only)

### 5. Cursor-Based Pagination

Uses cursor pagination (before UUID) instead of offset pagination.

**Rationale:**

- Stable pagination when new logs are added
- Better performance for large datasets
- Consistent with other list endpoints in the codebase

### 6. Batch Target Resolution

Targets (roles, channels, etc.) are resolved in batch queries to avoid N+1 issues.

**Rationale:**

- Single query per target type instead of per entry
- Significantly better performance for large result sets
- Map-based lookup for O(1) target resolution

## Consequences

### Positive

- **Accountability**: All administrative actions are tracked with actor, timestamp, and changes
- **Forensics**: Before/after snapshots enable investigating what changed
- **Security**: VIEW_AUDIT_LOG permission controls access; rate limiting prevents abuse
- **Performance**: Batch queries and indexing ensure sub-100ms response times
- **Maintainability**: Separate service with helper functions for consistent usage

### Negative

- **Storage**: Audit logs consume database space (~1KB per entry typical)
- **Write Latency**: Small overhead for each audited action
- **Incomplete Coverage**: Initial release only covers role and member actions

### Neutral

- **Real-time Updates**: WebSocket broadcasts new audit entries to connected admins
- **Immutability**: No update/delete APIs exposed (by design)

## Alternatives Considered

### Alternative 1: Async Queue-Based Logging

- **Pros**: No latency impact on primary operations, scalable
- **Cons**: Risk of losing logs, eventual consistency, more complex
- **Why rejected**: Audit logs must be reliable; slight latency is acceptable

### Alternative 2: Event Sourcing

- **Pros**: Complete history, can replay events, audit built-in
- **Cons**: Major architecture change, complex to implement
- **Why rejected**: Overkill for audit logging requirement only

### Alternative 3: Third-Party Audit Service

- **Pros**: Managed service, advanced analytics, compliance features
- **Cons**: External dependency, cost, data leaving system
- **Why rejected**: Self-hosted solution preferred for control and simplicity

### Alternative 4: Log File Analysis

- **Pros**: No database overhead, existing log infrastructure
- **Cons**: Hard to query, no structured data, poor UX
- **Why rejected**: Administrators need searchable, filterable UI

## References

- [Feature Spec](../features/f017-audit-logs.md)
- [Data Model](../architecture/data-model/admin.md) - Audit log tables
- [Component Interfaces](../architecture/components/gateway.md) - Gateway API
