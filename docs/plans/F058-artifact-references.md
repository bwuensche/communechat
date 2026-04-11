# Plan: F058 - Artifact References in Messages

**Author**: Lead | **Created**: 2026-04-11 | **Status**: Completed

## Overview

Enable users and agents to attach references to existing artifacts when sending chat messages. Referenced artifacts display as compact preview cards in messages. A popover picker in the composer lets users search and select artifacts. The OpenClaw plugin's sendText function gains artifactIds support.

## Prerequisites

Before implementing, complete these steps:

- [x] Read feature spec: [docs/features/f058-artifact-references.md](../features/f058-artifact-references.md)
- [x] Read relevant architecture: [docs/architecture/COMPONENTS.md](../architecture/COMPONENTS.md), [docs/architecture/data-model/messaging.md](../architecture/data-model/messaging.md)
- [x] Check [LEARNINGS.md](../../LEARNINGS.md) for related issues
- [x] Verify dependencies are complete: F045d (Artifact System), F051 (Channel Artifacts), F009 (File Uploads)
- [x] Architecture review completed — junction table sound, CASCADE on both FKs, batch loading follows file attachment pattern

## Approach

### Option A: Junction Table with Batch Loading (Recommended)

**Description**: Add a `message_artifact_refs` junction table linking messages to artifacts. Extend the `createMessage` service function with `artifactIds` validation. Batch-load artifact refs alongside attachments and reactions using the same `Map<messageId, ArtifactRef[]>` pattern.

**Pros**:

- Follows established file attachment batch-loading pattern exactly
- FK integrity with CASCADE cleanup
- Indexed for both forward (message → artifacts) and reverse (artifact → messages) lookups
- No payload bloat — `ArtifactRef` is a compact projection (~200 bytes)

**Cons**:

- Extra JOIN query on message fetch (mitigated by batch loading)

**Effort**: L

### Option B: JSONB Array Column on Messages

**Description**: Add `artifact_ids JSONB` column directly on the messages table.

**Why not chosen**: No FK integrity, harder to query reverse lookups (which messages reference artifact X), no CASCADE cleanup, requires GIN index for containment queries.

## Implementation Steps

### Phase 1: Types & Schema (Lead)

1. [ ] Add `ArtifactRef` interface to `packages/types/src/agent.ts`
   - **Files**: `packages/types/src/agent.ts`
   - **Details**: Compact type: `{ id, type, title, summary, authorId, createdAt }`

2. [ ] Add `artifactRefs` to `Message` interface
   - **Files**: `packages/types/src/entities/index.ts`
   - **Details**: Optional `artifactRefs?: ArtifactRef[]` field

3. [ ] Add `artifactRefs` to `MessageWithAuthor` in message service
   - **Files**: `apps/gateway/src/modules/messages/service.ts`
   - **Details**: Add field to interface and `messageToPublic()` function

4. [ ] Create migration 0043: `message_artifact_refs` junction table
   - **Files**: `packages/db/migrations/0043_message_artifact_refs.sql`, `packages/db/migrations/meta/_journal.json`
   - **Details**: `(message_id, artifact_id, position)` with CASCADE on both FKs, index on `artifact_id`

5. [ ] Add `messageArtifactRefs` to Drizzle schema
   - **Files**: `packages/db/src/schema.ts`

6. [ ] Add `artifactIds` to `createMessageSchema`
   - **Files**: `packages/utils/src/validation.ts`
   - **Details**: `artifactIds: z.array(z.string().uuid()).max(10).optional()`, update refine to allow artifact-only messages

7. [ ] Validate migration
   - **Command**: `pnpm run validate-migrations` in packages/db

### Phase 2: Backend (backend agent)

8. [ ] Add `getArtifactRefsForMessages(messageIds: string[])` batch loader
   - **Files**: `apps/gateway/src/modules/agents/artifact-service.ts`
   - **Details**: Returns `Map<string, ArtifactRef[]>`. Single JOIN query: `message_artifact_refs JOIN artifacts`. Truncate summary to 100 chars. Follow `getAttachmentsForMessages` pattern.

9. [ ] Add `linkArtifactRefsToMessage(artifactIds, messageId)` function
   - **Files**: `apps/gateway/src/modules/agents/artifact-service.ts`
   - **Details**: Insert junction rows with positional ordering

10. [ ] Add `validateArtifactRefs(artifactIds, serverId, userId)` function
    - **Files**: `apps/gateway/src/modules/agents/artifact-service.ts`
    - **Details**: Batch-fetch artifacts by IDs, verify count matches, verify all `serverId` values match, check `VIEW_ARTIFACTS` permission

11. [ ] Update `createMessage` to accept and process `artifactIds`
    - **Files**: `apps/gateway/src/modules/messages/service.ts`
    - **Details**: Add `artifactIds` param, call validate, call link, include in response

12. [ ] Update `getMessages` and `getMessagesAround` to batch-load artifact refs
    - **Files**: `apps/gateway/src/modules/messages/service.ts`
    - **Details**: Add `getArtifactRefsForMessages` call alongside `getAttachmentsForMessages` and `getReactionsForMessages`. Pass to `messageToPublic`.

13. [ ] Update message routes to pass `artifactIds`
    - **Files**: `apps/gateway/src/modules/messages/routes.ts`
    - **Details**: Destructure `artifactIds` from validated body, pass to `createMessage`

14. [ ] Ensure `getMessage` (single) also loads artifact refs
    - **Files**: `apps/gateway/src/modules/messages/service.ts`

### Phase 3: Frontend (frontend agent)

15. [ ] Create `ArtifactRefPreview` component
    - **Files**: `apps/web/src/components/chat/ArtifactRefPreview/ArtifactRefPreview.tsx`, `ArtifactRefPreview.module.css`, `index.ts`
    - **Details**: Compact card with type tag, title, summary, author, timestamp. Clickable → opens ArtifactViewer. Follows approved design mockup.

16. [ ] Create `ArtifactPicker` popover component
    - **Files**: `apps/web/src/components/chat/ArtifactPicker/ArtifactPicker.tsx`, `ArtifactPicker.module.css`, `index.ts`
    - **Details**: Search input (debounced 300ms), type filter pills, scrollable artifact list with checkmarks. Uses existing artifacts store `fetchArtifacts` for data.

17. [ ] Update `MessageComposer` with artifact attach button and staged chips
    - **Files**: `apps/web/src/components/chat/MessageComposer/MessageComposer.tsx`
    - **Details**: Add artifact button (next to file attach), integrate ArtifactPicker, show staged artifact chips above input, pass `artifactIds` in send

18. [ ] Update `MessageItem` to render `ArtifactRefPreview` cards
    - **Files**: `apps/web/src/components/chat/MessageItem/MessageItem.tsx`
    - **Details**: Render artifact ref previews after file attachments, before reactions

19. [ ] Update message store to handle `artifactIds` in send and `artifactRefs` in display
    - **Files**: `apps/web/src/stores/messages.ts`
    - **Details**: Add `artifactIds` param to message sending, include `artifactRefs` from API response

### Phase 4: Wiring (Lead)

20. [ ] Verify route mounting includes artifact ref support
    - **Files**: `apps/gateway/src/index.ts`
    - **Details**: No new routes needed — existing message routes are extended

21. [ ] Verify WebSocket `message:new` event includes `artifactRefs`
    - **Files**: `apps/gateway/src/ws/websocket-handler.ts`
    - **Details**: `MessageNewEvent` extends `Message`, which now includes `artifactRefs` — should work automatically

### Phase 5: OpenClaw Plugin (Lead)

22. [ ] Add `artifactIds` to `SendOptions` type
    - **Files**: `openclaw-commune/src/types/plugin-sdk.ts`

23. [ ] Update `sendText` to pass `artifactIds` in request body
    - **Files**: `openclaw-commune/src/outbound.ts`

24. [ ] Add `artifactIds` to `commune_upload_artifact` tool response guidance
    - **Files**: `openclaw-commune/src/tools/commune-artifacts.ts`
    - **Details**: After creating an artifact, the tool's response can suggest using the artifact ID in a message

## Test Strategy (TDD)

Tests are written as the first implementation artifact — before feature code. They define the contract agents implement against.

### Test Scaffold Files

| File                                                          | Category                          | Owner           |
| ------------------------------------------------------------- | --------------------------------- | --------------- |
| `apps/gateway/src/__integration__/f058-artifact-refs.test.ts` | Functional, Security, Performance | Lead → backend  |
| `apps/web/src/stores/messages-artifact-refs.test.ts`          | Functional (store)                | Lead → frontend |

### Test Categories Applied

- [x] **Functional**: Happy path (create with refs, fetch with refs), empty message with refs only, max refs exceeded, multiple refs ordering
- [x] **Integration**: Create → fetch round-trip, batch loading with multiple messages, artifact deletion cascade, WebSocket event shape
- [x] **Security**: Unauthenticated, non-member, cross-server artifact, missing VIEW_ARTIFACTS permission, invalid UUID
- [x] **Performance**: Batch loading 50 messages with refs uses single query pattern, no N+1

### Key Test Cases

**Functional**:

- [ ] Create message with 1 artifact ref — ref linked, included in response
- [ ] Create message with multiple artifact refs — ordered by position
- [ ] Create message with artifact refs only (no text, no files) — succeeds
- [ ] Create message with invalid artifact ID — returns 400
- [ ] Create message with non-existent artifact — returns 400
- [ ] Fetch messages — artifact refs batch-loaded and included

**Security**:

- [ ] Unauthenticated request with artifactIds — returns 401
- [ ] Non-member with artifactIds — returns 403
- [ ] Cross-server artifact reference — returns 400
- [ ] User without VIEW_ARTIFACTS attaches artifact — returns 403

**Performance**:

- [ ] Fetching 20 messages with artifact refs — refs loaded in single batch query

### Agent Test Rules

- Agents receive their test file paths and must make pre-written tests pass
- Agents MAY add new tests for discovered edge cases
- Agents must NOT delete, comment out, or `.skip` any pre-written test

## Documentation Updates

After implementation, update these docs (run `/docs-touched` to verify):

- [ ] `docs/features/f058-artifact-references.md` — Update status to Done, add implementation notes
- [ ] `docs/architecture/components/backend.md` — Add artifact ref endpoints
- [ ] `docs/architecture/data-model/messaging.md` — Add junction table
- [ ] `BACKLOG.md` — Mark F058 complete, check acceptance criteria
- [ ] `WHATS_NEW.md` — Add entry

## Risks & Mitigations

| Risk                               | Impact | Likelihood | Mitigation                                                           |
| ---------------------------------- | ------ | ---------- | -------------------------------------------------------------------- |
| Message payload bloat with 10 refs | L      | L          | ArtifactRef is compact (~200 bytes), truncate summary to 100 chars   |
| N+1 queries on message list        | H      | M          | Enforce batch loading pattern, performance test asserts single query |
| Permission check perf on create    | L      | L          | Single batch query for artifacts, reuse permission middleware        |

## Open Questions

- None — all decisions made

## Review Checklist

Before starting implementation, verify:

- [x] Approach aligns with feature spec acceptance criteria
- [x] All dependencies are identified and complete
- [x] Test strategy covers acceptance criteria
- [x] Documentation update list is complete
- [x] No conflicts with existing ADRs
- [x] Design system rules followed (frontend design in progress)

---

## Execution Log

### Session 1 - 2026-04-11

**Completed**:

- Feature spec created (f058-artifact-references.md)
- Wireframe created (docs/designs/F058/wireframe.html)
- Architecture review completed (junction table sound, CASCADE approved)
- Implementation plan created

**Next**:

- Design mockup approval
- Test scaffold generation
- Phase 1: Types & Schema
- Phase 2-3: Agent implementation
