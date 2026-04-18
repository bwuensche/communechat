# Downstream Handoff: F065 — Server Logo on Creation

**Status**: ✅ Done (commune-cli, 2026-04-17) · 📋 Pending (openclaw-commune — future consideration)
**Gateway PR / Commit**: no gateway change — feature was already supported; frontend UX polished 2026-04-17
**Written**: 2026-04-17

## API Surface Change Summary

**No new routes, no schema changes, no type additions.** This handoff documents a pre-existing but previously unexposed capability:

- `POST /api/v1/servers` has accepted an `icon` field since the route was created, but neither the commune-cli nor the openclaw-commune plugin forwarded it.
- The frontend `CreateServerModal` already wired the file to the store; this session improved its UX (camera SVG, hover overlay, client-side validation, "Remove" link, mobile bottom-sheet).

### Existing API contract (for reference)

```
POST /api/v1/servers    multipart/form-data    auth required
```

| Field         | Type   | Required | Constraints               |
| ------------- | ------ | -------- | ------------------------- |
| `name`        | string | yes      | 1–100 chars               |
| `description` | string | no       | max 500 chars             |
| `icon`        | File   | no       | PNG / JPG / GIF, max 8 MB |

**Error codes** (from gateway `s3.ts` `UploadError`):

| HTTP | Code             | Meaning                                            |
| ---- | ---------------- | -------------------------------------------------- |
| 400  | `FILE_TOO_LARGE` | icon > 8 MB                                        |
| 400  | `INVALID_TYPE`   | MIME not in `image/png`, `image/jpeg`, `image/gif` |
| 500  | `UPLOAD_FAILED`  | S3 write failed                                    |

**Response** (201): `{ server, defaultChannel, defaultRole }` — `server.iconUrl` is set to the proxy path `/api/v1/servers/{id}/icon` when an icon was uploaded; `null` otherwise.

---

## commune-cli (`tools/commune-cli/`)

**Update required**: **yes** — `server create` silently drops the icon today (acknowledged in the command's own comment block at line 1–6 of `src/commands/server.ts`).

**Files likely affected**:

- `tools/commune-cli/src/commands/server.ts`
- `tools/commune-cli/src/commands/server.test.ts`

**Action checklist**:

- [x] Add `--icon <path>` option to the `server create` sub-command (`ServerCreateOptions` interface + `.option("--icon <path>", "Path to server icon (PNG/JPG/GIF, max 8 MB)")`)
- [x] In `createServer()` handler: if `opts.icon` is provided, read with `await fs.readFile(opts.icon)` (wrap in try/catch — throw `CliError({ code: "E_USAGE", message: "icon file not found: ..." })` on `ENOENT`)
- [x] Client-side validation before sending (fail fast, no wasted upload):
  - Detect MIME from extension (`path.extname`) — allowed: `.png`, `.jpg`, `.jpeg`, `.gif` — throw `CliError({ code: "E_VALIDATION", ... })` on mismatch
  - Check `buffer.byteLength > 8 * 1024 * 1024` — throw `CliError({ code: "E_VALIDATION", ... })` on excess
- [x] Append to FormData: `form.append("icon", new Blob([buffer], { type: mime }), path.basename(opts.icon))`
- [x] Map gateway error codes: `FILE_TOO_LARGE` / `INVALID_TYPE` (HTTP 400) → `E_VALIDATION`, `UPLOAD_FAILED` (HTTP 500) → `E_SERVER` — handled automatically via `cliErrorCodeFromStatus()`, no per-code branch needed
- [x] Update `withMeta` examples to include an icon example:
  - `'commune-cli server create --name "My Server" --icon ./logo.png'`
- [x] Exit code `3` (`E_VALIDATION`) already in the declared list `[0, 2, 3, 4, 5, 6, 7, 8, 9]`
- [x] **Tests** in `server.test.ts`:
  - Happy path: icon bytes sent in FormData, `form.get("icon")` is a Blob with correct MIME + filename + size (plus parametrized MIME detection for `.jpg` / `.jpeg` / `.gif`)
  - File not found: `E_USAGE` thrown, `fetch` not called
  - Wrong extension: `E_VALIDATION` thrown, `fetch` not called
  - File too large (> 8 MB): `E_VALIDATION` thrown, `fetch` not called
  - Gateway `FILE_TOO_LARGE` / `INVALID_TYPE` 400: mapped to `E_VALIDATION`
  - Gateway `UPLOAD_FAILED` 500: mapped to `E_SERVER`
- [x] `pnpm --filter @commune/cli typecheck && pnpm --filter @commune/cli test && pnpm --filter @commune/cli lint` — all green (792 tests, 0 lint errors)
- [x] `pnpm commune-cli schema --json | jq '.data.commands[] | select(.name == "server create")'` confirms `--icon` in `options`

---

## openclaw-commune plugin (`openclaw-commune/`)

**Update required**: **no — future consideration only.**

The plugin currently has no server-management tools (`tools/index.ts` registers only artifact, effects, and audio tools). There is no `commune_create_server` tool to update.

**If a server-creation tool is added in a future session**, it must include:

```typescript
// Optional icon field — mirrors the artifact upload pattern (src/artifacts.ts)
icon?: {
  mimeType: "image/png" | "image/jpeg" | "image/gif";
  base64EncodedContent: string;       // raw base64, not data URL
  filename: string;                   // e.g. "logo.png"
}
```

Implementation pattern (when the time comes):

1. Client-side MIME + size checks (decode base64 to get byte length first)
2. `const form = new FormData(); form.append("icon", new Blob([bytes], { type: mimeType }), filename)`
3. `await runtime.http.upload(accountId, "servers", form)` — the `upload()` method handles multipart + auth header
4. Decode gateway errors into typed subclasses (see `decodeArtifactError()` in `src/artifacts.ts` for the pattern)

No action required this session.

---

## Verification

### commune-cli smoke test (run after implementation)

```bash
# Requires a running gateway + auth token
commune-cli auth login --email test@test.com --password testpassword123

# Happy path — server created with icon
commune-cli server create --name "Logo Test" --icon ./test-icon.png \
  --json | jq '.data.server.iconUrl'
# Expected: "/api/v1/servers/<uuid>/icon"

# Validation — wrong type
commune-cli server create --name "X" --icon ./README.md
# Expected: exit 2, code E_VALIDATION

# Validation — file too large (create a >8MB file first)
dd if=/dev/urandom of=/tmp/big.png bs=1M count=9
commune-cli server create --name "X" --icon /tmp/big.png
# Expected: exit 2, code E_VALIDATION
```

### Unit tests

```bash
pnpm --filter @commune/cli test -- --reporter=verbose server
```
