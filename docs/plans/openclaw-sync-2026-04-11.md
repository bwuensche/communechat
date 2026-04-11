# OpenClaw SDK Sync — 2026-04-11

**Baseline:** 2026-04-07 (last Commune plugin update: "adjust plugin")
**OpenClaw version:** 2026.4.11
**Period covered:** 2026-04-07 → 2026-04-11
**Commits analyzed:** ~45 core SDK + ~90 runtime/gateway + ~75 Discord + ~65 Telegram + ~55 Slack

---

## Tasks

### Required Adjustments

- [x] **Add `shouldTreatDeliveredTextAsVisible` to outbound adapter**
  - New optional method on `ChannelOutboundAdapter` (`outbound.types.ts:88`)
  - All three bundled plugins (Discord, Telegram, Slack) now implement it
  - Without it, ACP block text won't be treated as visible output — approval blocks appear as "silent" deliveries
  - Implementation: return `true` for `kind === "block"` with non-empty text (matches Slack pattern)
  - Files: `openclaw-commune/src/types/plugin-sdk.ts`, `openclaw-commune/src/channel.ts`

- [x] **Update SDK version references from v2026.4.2 → v2026.4.11**
  - Header comments in `types/plugin-sdk.ts`, `channel.ts`, `index.ts`

- [x] **Sync `ChannelOutboundAdapter` type stubs with upstream v2026.4.11**
  - Added missing optional fields to `ChannelOutboundAdapter`: `chunkerMode`, `sanitizeText`, `normalizePayload`, `shouldSkipPlainTextSanitization`, `shouldSuppressLocalPayloadPrompt`, `beforeDeliverPayload`, `targetsMatchForReplySuppression`, `sendPayload`
  - Added missing fields to `ChannelOutboundContext`: `audioAsVoice`, `mediaAccess`, `mediaReadFile`, `gifPlayback`, `forceDocument`, `gatewayClientScopes`
  - Added new supporting types: `ChannelOutboundPayloadHint`, `ChannelOutboundTargetRef`
  - Files: `openclaw-commune/src/types/plugin-sdk.ts`

- [x] **Set up SDK path aliasing and create approval runtime type shims**
  - Added `openclaw/plugin-sdk/*` path mapping in `tsconfig.json` → `src/types/sdk/*.ts`
  - Created `src/types/sdk/approval-handler-runtime.ts` with full lifecycle adapter types
  - Created `src/types/sdk/approval-handler-adapter-runtime.ts` with lazy adapter factory types
  - Added `openclaw` as devDependency and peerDependency in `package.json`

- [x] **Implement centralized approval lifecycle adapter**
  - Created `src/approval-handler.runtime.ts` implementing `ChannelApprovalNativeRuntimeAdapter`
  - Availability: checks configured accounts, routes by `turnSourceChannel === "commune"`
  - Presentation: builds pending/resolved/expired payloads with approval component blocks
  - Transport: delivers via `sendText`, updates via `editMessage`, deletes via `deleteMessage`
  - Observe: logs delivery errors
  - Backward-compatible — existing `approval-native.ts`, `approval-delivery.ts`, `approval-render.ts` unchanged

### Investigated & Skipped

- [x] ~~**Consider `registerTextTransforms()`**~~ — **Skipped**
  - New plugin API method (`202f80792e`) for input/output text replacements
  - **Finding:** No bundled plugins use `registerTextTransforms` yet. Commune has no text preprocessing needs — messages pass directly through to the HTTP API. Adoption would add complexity without benefit.

- [x] ~~**Add streaming deduplication**~~ — **Not needed**
  - Slack added partial streaming reply dedup (`10c87527d5`)
  - **Finding:** Commune's block streaming is runtime-managed via `blockStreamingCoalesceDefaults`. The OpenClaw runtime's coalescing system deduplicates before calling `sendText()`. Commune's REST/SSE mode doesn't have Slack's risk of duplicate chunks. No plugin-level dedup needed.

### Future Work

- [ ] **Wire approval runtime adapter into channel.ts**
  - The `communeApprovalNativeRuntime` adapter is implemented but not yet wired into the channel plugin export. When OpenClaw's runtime starts calling the new adapter interface, add it to the `approval` section in `channel.ts`.

- [ ] **Implement approval replay on reconnect**
  - New `listPendingRecords()` + gateway methods `exec.approval.list`/`plugin.approval.list` (`6484b41eb9`)
  - Basic replay works automatically through existing `ChannelApprovalNativeAdapter`. Interactive state recovery (approval buttons surviving reconnection) requires wiring the centralized adapter.

---

## Test Coverage

- **172 tests passing** across 12 test files
- New: 6 tests for `shouldTreatDeliveredTextAsVisible` (channel.test.ts)
- New: 12 tests for `communeApprovalNativeRuntime` (approval-handler-runtime.test.ts)
  - eventKinds, availability (configured/not-configured, channel routing)
  - presentation (pending exec/plugin, resolved allow/deny, expired)
  - transport (prepare target, deliver pending)

---

## New Possibilities (Reference)

| Feature                            | Source            | Commune Benefit                              | Complexity |
| ---------------------------------- | ----------------- | -------------------------------------------- | ---------- |
| Plugin text transforms             | Core `202f80792e` | Pre/post LLM text rewriting                  | Low        |
| Approval replay on startup         | Core `6484b41eb9` | Surface pending approvals on reconnect       | Medium     |
| Thread routing in delivery context | Core `110782a26a` | Thread-aware delivery (already have threads) | Low        |
| Active Memory recall plugin        | Core `b83726d13e` | Memory-augmented agents                      | Medium     |
| Subagent thread announcements      | Core `ac13b09b74` | Better threaded agent UX                     | Low        |

---

## Bundled Plugin Highlights

**Discord:** Centralized approval lifecycle, hardened DM ACP binding recovery/reset, cover image support for events, import cycle cleanup.

**Telegram:** Thread-aware native command replies, tightened `allowFrom` validation, media leak fix, module boundary splits.

**Slack:** Partial streaming reply deduplication, ACP block text as visible output, HTTPS_PROXY/NO_PROXY support for Socket Mode, auth-preserving media redirects.
