---
name: F063 Artifact Editor — Security Review Findings (Apr 2026)
description: Design-phase security review of F063 artifact editor. Key gaps in channelId scope enforcement, version content disclosure, lock-holder identity leak, and agent scope expansion.
type: project
---

Design-phase security review of F063 (Artifact Editor with Phased Collaboration).
Report written at `docs/reviews/f063-security-review.md`.

**Why:** Spec and architecture review existed but no security-specific review before implementation.

**How to apply:** Reference these patterns when reviewing the Phase 4 implementation (artifact-routes.ts,
artifact-service.ts, ArtifactEditor, ArtifactHistoryPanel).

## Summary of Findings (0 Critical / 4 High / 8 Medium / 4 Low / 5 Info)

### High

- **H-001 (AuthZ)**: PUT broadening to EDIT_ARTIFACTS does not explicitly require channel-level
  override check (checkChannelEditArtifacts) when artifact.channelId is set. Implementer must
  fetch artifact first, then dispatch to channel vs server permission helper. Pattern mirrors
  existing checkChannelViewArtifacts / checkChannelUploadArtifacts.

- **H-002 (Data Exposure)**: Version list and version content endpoints must use channel-scoped
  VIEW_ARTIFACTS check (checkChannelViewArtifacts) when artifact.channelId is set. A user
  with server-level VIEW but channel deny override could read version content.

- **H-003 (Info Leak)**: 409 CONFLICT on lock-held includes editorId. Must confirm caller has
  VIEW_ARTIFACTS before returning editorId. DELETE /lock must return generic 403, not identify
  the lock holder to non-holders.

- **H-004 (Privilege Escalation)**: Migration grants EDIT_ARTIFACTS to all roles with UPLOAD_ARTIFACTS.
  Existing agent tokens with `agent:artifacts` scope silently gain edit rights on human-authored
  artifacts. Operators must audit after migration. New agents should default to upload-only.

### Key Medium Patterns

- Lock check on PUT must be atomic Lua CAS (not Redis GET + Postgres write with race window).
  ARCH-005 recommends this but spec doesn't mandate it — spec must be amended.
- No rate limit defined in spec for lock-acquire (ARCH-008 has it but not in AC), version reads,
  or restore. Need explicit spec AC entries.
- metadata field on PUT: no depth/size cap in Zod schema — only service-layer cap. Add Zod refine.
- DELETE /lock missing explicit server-membership check note — correct behavior (lock-holder check
  is stricter) but must be documented to prevent implementation drift.
- Metadata-only saves not clearly covered by ARTIFACT_SAVE audit log — spec ambiguity.
- collaborationMode column should be added in migration 0047 (not 0048) for Phase B safety.
- route-security.ts manifest must be updated: PUT /artifacts/:id changes from authorization:"ownership"
  to authorization:"permission" with requiredPermissions:["EDIT_ARTIFACTS"].

### Key Info Patterns

- HTML/image artifacts: client-side Edit button gate must have matching server-side type check
  (PUT with content field for html/image should return 400 UNSUPPORTED_TYPE, not just rely on
  client hide).
- WS heartbeat from non-holder must be silently dropped (not error) — prevents WS flood if client
  sends heartbeats for all visible artifacts.
- ArtifactUpdatedEvent carries full content (up to 5 MB). broadcastToChannel (not broadcastToServer)
  should be default for channel-scoped artifacts to limit WS I/O.
- Save nonce (optional UUID in PUT body) for idempotent retry — reuses F062 pattern, not required
  but recommended for correctness under network instability.

## Confirmed Safe by Review

- CSRF coverage: all new state-changing routes covered by default (no exempt-path changes needed).
- API token CSRF exemption: cmc\_ Bearer tokens correctly bypass CSRF.
- Lock TTL-based cleanup: crash recovery is correct (no cleanup job needed).
- Version pruning: UNIQUE (artifact_id, version_number) constraint is safety net for concurrent saves.
- ON DELETE CASCADE handles orphaned version rows on artifact deletion.
- Author fallback preserved: legacy flows not broken by permission broadening.
