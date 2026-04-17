# commune-cli review — 2026-04-17

> Four-agent review (completeness · DX · invariants · security) against
> `tools/commune-cli/` at commit `f6dd59f`. Kept as a living punch list:
> check items off here as they land, and move any new findings into the
> appropriate section.

## Grades by dimension

| Dimension                   | Grade  | Headline concern                                                               |
| --------------------------- | ------ | ------------------------------------------------------------------------------ |
| Completeness & API coverage | B+     | Invites, message edit/delete, server/channel list absent; `rpc` vs `raw` drift |
| DX / ease of use            | A−     | Schema lacks `choices` / `streaming` / `resolvedFrom`; doctor false-positive   |
| Architecture & invariants   | A−     | I10 broken on three destructive commands (helper exists, unused)               |
| Security                    | B+     | `--trace` logs plaintext password hashes and freshly-minted tokens in bodies   |
| **Overall**                 | **A−** | Small-patch fixes across four groups; no architectural rework needed           |

## What the CLI gets right (don't regress)

- Envelope shape, NDJSON terminators, and `requestId` threading are exact per DESIGN §P2/P3 (`src/lib/output.ts`).
- Bootstrap idempotency is real: every mutating step tracks `skipped`, and `--no-set-defaults` is honored without a re-fetch race (`src/lib/bootstrap.ts:273-312`).
- Profile I/O is genuinely atomic: lock + tmp + fsync + rename + post-chmod (`src/lib/profile.ts:285-323`).
- I13's `next-actions-coverage.test.ts` walks the full schema and resolves every structured retry target; `exit-code-coverage.test.ts` does the same for exit-code reachability.
- Route-hash handshake fails closed, is cached per process, and is covered by `client-version-check.test.ts`.
- 10 of 13 invariants are enforced by greppable meta-tests or test helpers, well above DESIGN §11's "aspirational" bar.

## P0 — fix first

- [x] **SEC-M001** `--trace` leaks credentials in request/response bodies.
  - Location: `src/lib/client.ts:573` (request), `:457-458` (response).
  - Why: `auth login` sends `{password: <sha256>}` (replayable against `/auth/login`); `token create` / `webhook create` / `webhook rotate` put raw `cmc_*` / webhook tokens in response bodies. Headers already redact correctly; bodies don't.
  - Fix: `redactBodyFields()` mirroring the `SENSITIVE_COOKIES` pattern, applied at both trace paths and the debug-truncated path.
  - Extend `src/lib/debug.test.ts` with password-hash + response-token cases.
- [x] **INV-I10** `--yes` missing on destructive ops.
  - Locations: `commands/token.ts:141-157` (revoke), `commands/webhook.ts:246-276` (rotate), `commands/dev.ts:96-112` (reset).
  - Helper `assertYesOrThrow` already exists at `commands/_helpers.ts:163`.
  - Fix: add `.option("--yes", …)` + `assertYesOrThrow(opts.yes, …)` + extend `PER_SITE_COMMANDS` in `src/lib/next-actions-coverage.test.ts` + unit tests for each.

## P1 — meaningful quality gains

- [x] **COV — invite commands.** Gateway has `/invites/:code`, `/:code/join`, `/servers/:id/invites`. Without CLI surface, multi-user bootstraps still need curl — and invites are literally part of the DESIGN §1 motivating 17-curl chain. Add `invite preview`, `invite join`, `invite create`.
- [x] **COV — message edit/delete/reactions.** Routes exist at `apps/gateway/src/modules/messages/routes.ts:170,227,265,320`. Agent workflows (`/feature`, `frontend-test`) hit this daily.
- [x] **COV — server/channel list + get.** Needed to verify existing state before invoking bootstrap.
  - [x] `server list`, `server get` — landed.
  - [x] `channel list`, `channel get` — landed.
- [x] **DX — schema metadata gaps.** In `src/lib/schema.ts:19-42`, add:
  - `CommandOption.choices?: string[]` — wire from commander's `argChoices`. `artifact --type`, `webhook --type`, `completion <shell>` need this.
  - `CommandSchemaEntry.streaming?: boolean` — on ~8 NDJSON-emitting commands so agents can pre-select `jq -c`.
  - `CommandOption.resolvedFrom?: string[]` — e.g. `["flag", "env:COMMUNE_CHANNEL_ID", "profile:defaults.channelId"]` for defaults-from-profile flags.
- [x] **DX — doctor false-positive.** `commands/doctor.ts:139-146` returns `status: "fail"` with detail `"skipped (no token)"`, and `:335-337` exits 1. A fresh-clone `doctor` invocation is therefore falsely treated as a readiness-check failure. Add a `skip` status or downgrade to `warn`.
- [x] **ARCH — DESIGN §P7 `rpc` vs `raw` drift.** Resolved: `raw<T>(path)` is the doctrine. `CliClient.rpc` + `handle()` + `hc` import + `AppType` import + `hono` runtime dep all deleted (self-enforcing gate against regression). DESIGN §P7 / §4-I4 / §5 / §8 / §10 rewritten; CLAUDE.md step 2 + output-contract invariants updated. Route drift caught at runtime via the `BUILD_ROUTE_HASH` handshake (standalone binaries) and the live-gateway integration suite (dev).
- [ ] **ARCH — `dev impersonate` shipped stub.** `commands/dev.ts:120-156` returns a hardcoded "not implemented" template. Either thread a real gateway route or remove the leaf entirely — shipped stubs in an authed CLI invite agents to parse the template as success.

## P2 — polish

- [ ] **SEC-L005** `--password` flag missing the `ps aux` visibility warning all three other secret flags carry (`commands/auth.ts:144-146`).
- [ ] **SEC-L004** `apps/gateway/src/platform/dev-secret.ts:73-78` missing post-rename `chmodSync(0o600)`. Also: `readSecretFile` should detect and tighten loose permissions on a pre-existing file.
- [ ] **DX — exit-code table only reachable from root `--help`.** Add shared `EXIT_CODE_EPILOGUE` via `.addHelpText("after", …)` on every noun.
- [ ] **DOC — DESIGN.md drift.**
  - §6 says "45-command tree" — actual is 76. Replace literal number with a reference to the `exit-code-coverage` meta-test's assertion so it self-updates via PR.
  - §3 architecture diagram omits `lib/ws-client.ts`, `lib/permissions.ts`, `lib/dev-secret.ts`, `lib/completion.ts`.
- [ ] **DOC — CLAUDE.md drift.** "Phase 2+ roadmap (reference only)" still lists `events tail`, `webhook *`, `agent memory`, `admin *` as not-in-MVP — all shipped.
- [ ] **COV — missing nouns (low value for agents, but worth noting):** agent profile/binding/status, pins, presence, search, voice, soundboard, feedback, auth register/verify/reset.
- [ ] **DX — `artifact save` example** uses a synthetic `--base-version` timestamp (`commands/artifact.ts:671-675`). A chained `$(commune-cli artifact get … | jq -r .data.artifact.updatedAt)` would be runnable as-is.
- [ ] **I13 coverage hole.** `PER_SITE_COMMANDS` in `next-actions-coverage.test.ts:27-47` is hand-maintained. A grep-walker that scans for `nextActions:` literals would close the drift window.
- [ ] **SEC-I002** `completion` shell escaping handles `'`, `[`, `]` but not backticks / `$()` / `${...}`. No current description contains these; worth hardening preventatively.

## False positives / not applicable

- ~~**P0-3 install URL**~~ — the review agent flagged `README.md:23` and `install.sh:32` pointing at `bwuensche/communechat` as a broken URL, thinking the repo was `better-chat` (the local folder name). The actual git remote IS `github.com/bwuensche/communechat.git`. No fix needed.
- L-001 / L-002 / L-003 from Phase 2 deferrals — rationale still holds, don't re-flag.

## Sequencing

One PR per group, in this order:

1. **(A)** SEC-M001 body redaction + `--password` warning + dev-secret chmod hardening — same-day.
2. **(B)** I10 `--yes` wiring across the three commands — same-day.
3. **(C)** invites + message edit/delete/reactions + server/channel list+get — one PR per noun.
4. **(D)** schema metadata (`choices` / `streaming` / `resolvedFrom`) + doctor status fix — one PR.
5. **(E)** DESIGN.md / CLAUDE.md sync (rpc/raw resolution, command count, stub removal) — doc PR.

Groups A and B are P0. Groups C–E are the "pay down the drift" work — none architectural, all 10–50 line patches.
