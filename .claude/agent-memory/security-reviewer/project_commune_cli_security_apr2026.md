---
name: commune-cli security review (Apr 2026)
description: Security review of tools/commune-cli/ — findings from focused Apr 2026 audit after Phase 2 hardening
type: project
---

Reviewed `tools/commune-cli/src/` fully (18 files) plus `apps/gateway/src/platform/dev-secret.ts`.

**Why:** Post-Phase-2 focused audit covering secret handling at rest/in-flight, gateway trust boundary, bootstrap privilege, supply chain, and output injection.

**How to apply:** Use as baseline for future CLI security deltas. Only re-check items where the code has changed since this review.

## Phase 2 findings — confirmed closed

- H-001 CSRF prefix over-match (exact-path `/api/v1/dev/users` now used)
- M-001 timing oracle in `isAuthorized` (length-padded `timingSafeEqual`)
- M-002 `.commune-cli/` missing from `.dockerignore` (fixed)
- M-003 `--token`/`--dev-token`/`--admin-key` argv leak (ps-aux warning in help text)
- M-004 token pollution on idempotent re-runs (revoke-then-create dedup)

## Deferred lows — rationale still holds (Apr 2026)

- L-001: Startup log says "DEV_BOOTSTRAP_TOKEN is set" — no token material, intentional operator hint
- L-002: devBootstrapToken held in CliClient memory — process exits, daemon mode doesn't exist
- L-003: gitignore self-test advisory-only — appropriate for monorepo-first, no standalone binary distribution yet

## New findings from Apr 2026 audit

### M-001-new: `--trace` logs plaintext password hash and webhook secrets (OPEN)

**Location:** `tools/commune-cli/src/lib/client.ts:573` (`formatRequestBody`), `client.ts:457` (`resData.body`)

- `formatRequestBody` with `trace=true` returns the raw JSON body verbatim, including `{ "password": "<sha256-hex>" }` from `auth login`
- `resData.body` in trace mode logs the raw response body, which includes the raw webhook token from `webhook create`/`webhook rotate` and the `cmc_*` secret from `token create`
- Fix: add `redactBodyFields()` that strips known sensitive field names (`password`, `token`) from parsed JSON before logging. Apply to both request body (formatRequestBody) and response body (resData.body).

### L-004: dev-secret no chmod after rename and no permission check on read (OPEN)

**Location:** `apps/gateway/src/platform/dev-secret.ts:73-78`

- `writeSecretFile` does not call `chmodSync(filePath, 0o600)` after `renameSync` (though mode on temp file is 0o600 so rename preserves it on Linux/macOS)
- `readSecretFile` does not check or tighten the file's permissions — a world-readable dev-secret goes undetected
- Contrast: `profile.ts` does explicit `fs.chmod(location.file, 0o600)` after rename
- Fix: add `try { chmodSync(filePath, 0o600) } catch {}` after renameSync; add stat+chmod tightening in readSecretFile

### L-005: `--password` missing ps-aux visibility warning (OPEN)

**Location:** `tools/commune-cli/src/commands/auth.ts:144-146`

- `--token`, `--dev-token`, `--admin-key` all have explicit "WARNING: visible in `ps aux`" text
- `--password` does not, even though passing a plaintext password on the command line exposes it in the process table
- Fix: add the warning to the `--password` option description; consider accepting `COMMUNE_PASSWORD` env var

## Confirmed clean (Apr 2026)

- Profile file: 0700 dir, 0600 file, atomic write, proper-lockfile, Zod validation
- Production short-circuit in `resolveDevBootstrapSecret`: hard `NODE_ENV === "production"` guard
- Authorization header redaction: JWT, cmc\_\*, devBootstrapToken, Cookie CSRF, Set-Cookie all redacted
- CSRF injection: exempts cmc\_\*, useDevBootstrapToken, GET/HEAD/OPTIONS — tested
- Route-hash handshake: fails closed, cached, warns on bypass, admin client skips
- Bootstrap privilege: cannot create global admin, cannot exfiltrate other users' tokens
- install.sh: SHA-256 before install, set -eu, EXIT trap cleanup, GITHUB_TOKEN via header not logged
- Completion scripts: only Commander tree data (static strings), no profile data flows in
