# ADR-012: Permission Bitmap Projection Architecture

## Status

Accepted

## Context

The system needed faster permission checks for channel-level access control. The existing approach computed effective permissions on every request by joining role tables, member-role assignments, and channel overrides — a multi-table join that became a bottleneck under load.

Two approaches were considered:

- **Option A — Projection tables with gradual cutover**: Keep role tables as the write-source-of-truth, maintain precomputed bitmap projections as derived caches for reads. Reads become projection-authoritative with fail-closed behavior when projection data is missing.
- **Option B — Hard cutover to new tables**: Migrate all reads and writes immediately to a new bitmap-native schema, removing the legacy role/override tables entirely.

## Decision

**Option A — Projection tables remain derived caches.**

The `role_tables`, `member_roles`, and `channel_permission_overrides` tables remain the write-source-of-truth for all permission mutations (role create/update/delete, member role assignment, channel override changes). A projection layer maintains precomputed bitmap columns (`server_member_projections.effective_permissions`, `channel_member_projections.effective_permissions`) that are recomputed on every write to the source tables.

Reads are projection-authoritative: permission checks query the projection tables directly rather than computing from source. When projection data is missing for a given user/channel combination, the system fails closed (denies access) rather than falling back to expensive live computation.

## Consequences

### Positive

- **Lower outage risk**: The legacy write path remains unchanged. If projections are broken, writes still succeed and a recompute can repair read state.
- **Safer staged rollout**: Can be deployed incrementally — enable projection reads per-server or per-channel while monitoring correctness.
- **Easier validation**: Projection output can be compared against live-computed results during rollout to verify correctness before making projections authoritative.
- **No write-path migration**: Role management UI, API endpoints, and admin tools continue writing to the same tables with the same schema.

### Negative

- **Dual-write complexity**: Every mutation to roles, member-roles, or channel overrides must trigger a projection recompute. Missing a write path leaves stale projections.
- **Recompute atomicity concerns**: The DELETE + INSERT pattern for channel projections must be transactional to avoid a window where reads see no row and fail-closed denies legitimate access.
- **Freshness monitoring overhead**: Requires a monitoring system to detect projection staleness (e.g., projection timestamp vs. source table modification timestamp).

### Neutral

- The dual-write complexity is manageable and temporary. Once projections are validated in production, the recompute hooks become a permanent but well-understood maintenance cost.
- Projection storage adds modest database overhead (two additional tables), but eliminates expensive multi-table joins on every permission check.

## Alternatives Considered

### Alternative: Hard Cutover to Bitmap-Native Schema (Option B)

- **Pros**: Simpler long-term architecture with a single source of truth. No dual-write complexity. No projection freshness concerns.
- **Cons**: High-risk migration requiring all reads and writes to switch simultaneously. Role management UI, API endpoints, and admin tools all need updating in a single release. Rollback requires a reverse migration. Any bug in the new write path could silently grant or deny permissions.
- **Rejected**: The blast radius of a permission system bug is too large (users locked out or over-permissioned). A staged approach with validation is safer for a security-critical subsystem.

## References

- [F047: Permission Bitmap Foundation](../features/F047-permission-bitmap-foundation.md)
- [Permission Data Model](../architecture/data-model/permissions.md)
