# Project Learnings

Solutions to problems encountered during development. **Read this before debugging.**

## How to Use This File

1. **Before debugging**: Search this file for related keywords
2. **After solving a tricky bug**: Add an entry (keep it brief)
3. **Regular maintenance**: Archive entries older than 3 months to `docs/archive/learnings/`

## Quick Reference (Most Common)

| Symptom | Solution | See |
|---------|----------|-----|
| JSON.stringify cannot serialize BigInt | Use `serializeRole()` from `lib/serializers.ts` | L001 |

---

## Active Learnings

### L001: BigInt fields cannot be JSON serialized
**Date**: 2026-01-12
**Symptoms**: `TypeError: JSON.stringify cannot serialize BigInt` when returning JSON response from API
**Root Cause**: Database fields with `bigint('field', { mode: 'bigint' })` return JavaScript BigInt, which JSON.stringify() cannot handle
**Solution**: Convert BigInt to string before JSON serialization using a helper like `serializeRole()` in `apps/gateway/src/lib/serializers.ts`
**Prevention**: Always serialize BigInt fields to strings in route handlers before calling `c.json()`. Use shared serializers from `lib/serializers.ts`
**Files**: `apps/gateway/src/lib/serializers.ts`, `packages/db/src/schema.ts` (roles.permissions, channelPermissionOverrides.allow/deny)

### Template for New Entries

```markdown
### L00X: [Brief Descriptive Title]
**Date**: YYYY-MM-DD
**Symptoms**: [What you observed - include error messages]
**Root Cause**: [Why this happened]
**Solution**: [How to fix it]
**Prevention**: [How to avoid it in future]
**Files**: `path/to/relevant/files`
```

---

## Patterns to Avoid

### DON'T: Store WebSocket connections in memory without cleanup
**Why**: Memory leaks under load, connections persist after disconnect
**Instead**: Use Redis for connection state, implement heartbeat/cleanup

### DON'T: Query database directly in route handlers
**Why**: Bypasses connection pooling, causes leaks under load
**Instead**: Use `packages/db/` functions which handle pooling

### DON'T: Broadcast to all connections without filtering
**Why**: Leaks data across servers/channels, security issue
**Instead**: Use Redis pub/sub with proper channel namespacing

---

## Environment-Specific Gotchas

### Local Development
- Docker must be running for database/Redis
- Port 5433 (Postgres), 6379 (Redis), 7880 (LiveKit)
- `.env.local` must exist even if empty

### CI/CD
- *To be documented when CI is set up*

### Production
- *To be documented when deployment is set up*

---

## Archived Learnings

<details>
<summary>Older entries (click to expand)</summary>

*No archived entries yet.*

</details>
