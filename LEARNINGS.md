# Project Learnings

Solutions to problems encountered during development. **Read this before debugging.**

## How to Use This File

1. **Before debugging**: Search this file for related keywords
2. **After solving a tricky bug**: Add an entry (keep it brief)
3. **Regular maintenance**: Archive entries older than 3 months to `docs/archive/learnings/`

## Quick Reference (Most Common)

| Symptom | Solution | See |
|---------|----------|-----|
| *No entries yet* | *Project just started* | - |

---

## Active Learnings

*No learnings yet. Add entries as you encounter and solve non-obvious bugs.*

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
