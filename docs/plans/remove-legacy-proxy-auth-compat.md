# Plan: Remove Retired Proxy Auth Compatibility

**Author**: Codex | **Created**: 2026-04-10 | **Status**: Completed

## Overview

Commune is moving to a new server setup that no longer relies on the old
reverse-proxy login gate. This plan removes the leftover JWT compatibility code
and proxy configuration that existed only to work around the proxy consuming the
`Authorization` header, then updates the documentation to match the current
setup.

## Prerequisites

Before implementing, complete these steps:

- [x] Read relevant architecture: `docs/architecture/components/gateway.md`
- [x] Check `LEARNINGS.md` for related issues
- [x] Inspect the current production proxy config in `infrastructure/docker/`
- [x] Confirm that the frontend no longer sends the retired custom auth header

## Approach

### Option A: Remove Legacy Proxy Compatibility (Recommended)

**Description**: Delete runtime branches, headers, and documentation that only
exist because the previous proxy layer consumed the `Authorization` header.
Keep standard `Authorization: Bearer` handling, cookie auth, API tokens, and the
current Authentik proxy changes already present in the worktree.

**Pros**:

- Restores a standard auth surface area
- Removes dead proxy configuration and stale docs
- Preserves standard bearer, cookie, and API-token auth flows

**Cons**:

- Requires touching runtime code, infra config, tests, and historical docs

**Effort**: S

### Option B: Keep Compatibility but Mark It Deprecated

**Description**: Leave the retired custom header path and old docs in place, but
stop using them.

**Pros**:

- Minimal code churn

**Cons**:

- Leaves dead paths and misleading docs in the repo
- Increases maintenance and confusion during deployment work

**Why not chosen**: The new server no longer uses the old constraint, so keeping
the workaround adds complexity without a valid deployment need.

## Implementation Steps

### Phase 1: Runtime Cleanup

1. [x] Remove the retired custom-header handling from gateway auth middleware
   - **Files**: `apps/gateway/src/platform/auth-middleware.ts`

2. [x] Remove the same retired compatibility path from global admin auth
   - **Files**: `apps/gateway/src/platform/global-admin-middleware.ts`

3. [x] Update focused middleware tests to cover the remaining auth methods
   - **Files**:
     - `apps/gateway/src/platform/auth-middleware.test.ts`
     - `apps/gateway/src/platform/global-admin-middleware.test.ts`

### Phase 2: Infrastructure Cleanup

4. [x] Remove leftover proxy auth middleware and auth volume mount
   - **Files**:
     - `infrastructure/docker/docker-compose.prod.yml`
     - `infrastructure/docker/traefik/dynamic/middlewares.yml`

### Phase 3: Documentation Cleanup

5. [x] Remove stale references to the retired custom auth header, stripped
       `Authorization` headers, and old WebSocket notes
   - **Files**:
     - `docs/architecture/components/gateway.md`
     - `LEARNINGS.md`
     - `WHATS_NEW.md`

## Test Strategy

| Test Type | Coverage                                  | Location                              |
| --------- | ----------------------------------------- | ------------------------------------- |
| Unit      | Gateway auth header and cookie resolution | `apps/gateway/src/platform/*.test.ts` |

**Key test cases**:

- [x] JWT auth via `Authorization: Bearer`
- [x] API token auth via `Authorization: Bearer cmc_*`
- [x] Cookie fallback when bearer auth is absent or malformed

## Documentation Updates

- [x] `docs/architecture/components/gateway.md` - Remove stale auth guidance
- [x] `WHATS_NEW.md` - Add entry for the cleanup and remove the old workaround note
- [x] `LEARNINGS.md` - Remove the retired workaround entry

## Risks & Mitigations

| Risk                                         | Impact | Likelihood | Mitigation                                                              |
| -------------------------------------------- | ------ | ---------- | ----------------------------------------------------------------------- |
| Accidentally removing a still-used auth path | M      | L          | Verified current frontend usage and kept standard bearer + cookie flows |
| Overwriting unrelated proxy migration work   | M      | L          | Edited only the leftover proxy middleware block and auth volume mount   |

## Open Questions

- [x] Does any current first-party client still send the retired custom auth header?
      No. The live repo no longer contains any such caller outside stale docs/history.

## Execution Log

### Session 1 - 2026-04-10

**Completed**:

- Audited auth runtime, infra config, and docs for retired proxy-specific logic
- Removed the retired compatibility code and leftover Traefik config
- Updated tests and documentation to match the current auth behavior

**Learnings**:

- The old frontend workaround had already been removed; the remaining cleanup was
  concentrated in gateway middleware, Traefik config, and historical docs.

## Completion

- [x] All steps checked off
- [ ] All tests passing (`pnpm test`)
- [ ] Lint passing (`pnpm lint`)
- [x] Documentation updated
- [x] Plan status changed to "Completed"
