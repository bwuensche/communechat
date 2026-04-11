# Feature: Artifact References in Messages

**ID**: F058 | **Status**: ✅ Done | **Priority**: P1 | **Size**: L

## What

Users and agents can attach references to existing artifacts when sending chat messages. Referenced artifacts display as compact preview cards below the message text — similar to file attachment previews — showing the artifact's type, title, summary, and author. Clicking a preview card opens the full ArtifactViewer modal. An "Attach Artifact" button in the message composer opens a popover picker with search and type filtering.

## Why

- Artifacts currently live in a separate browser panel with no connection to the conversation flow
- When an OpenClaw agent creates an artifact, there's no way to contextually link it to a message ("here's the contract I drafted")
- Users discussing work need to manually navigate to the artifact browser to find relevant artifacts
- Inline references make artifacts discoverable, conversational, and actionable — bridging the gap between structured content and real-time chat

## Acceptance Criteria

- [x] Messages can include artifact references (0-10 per message)
- [x] Artifact references stored in `message_artifact_refs` junction table with positional ordering
- [x] Compact preview card rendered for each referenced artifact (type icon, title, summary snippet, author, timestamp)
- [x] Clicking a preview card opens the existing ArtifactViewer modal
- [x] "Attach Artifact" button in composer opens a popover picker
- [x] Picker supports search (FTS on title+summary) and type filtering
- [x] Selected artifacts shown as removable chips above the input (like staged files)
- [x] Artifact references validated: must exist, same server, user has VIEW_ARTIFACTS
- [x] `createMessageSchema` updated with optional `artifactIds` field
- [x] Message API response includes populated artifact metadata (not just IDs)
- [x] Batch loading of artifact refs for message lists (no N+1)
- [x] OpenClaw `commune_send_message` tool supports `artifactIds` parameter
- [x] Deleted artifacts cascade-remove junction rows (refs silently vanish from messages)
- [x] WebSocket `message:new` event includes artifact ref data

## Technical Approach

### Components Affected

| Component                     | Change | Details                                                                     |
| ----------------------------- | ------ | --------------------------------------------------------------------------- |
| packages/db                   | New    | Migration: `message_artifact_refs` junction table                           |
| packages/db/schema            | Modify | Add `messageArtifactRefs` table definition                                  |
| packages/types/entities       | Modify | Add `artifactRefs` to `Message` interface                                   |
| packages/types/agent          | New    | `ArtifactRef` compact type for message display                              |
| packages/utils/validation     | Modify | Add `artifactIds` to `createMessageSchema`                                  |
| apps/gateway/messages/service | Modify | Validate & link artifact refs on message create, batch-load on fetch        |
| apps/gateway/messages/routes  | Modify | Pass `artifactIds` through to service                                       |
| apps/web/stores/messages      | Modify | Include `artifactIds` in send, handle artifact refs in display              |
| apps/web/components/chat      | New    | `ArtifactPicker` popover, `ArtifactRefPreview` card, staged chips           |
| apps/web/components/chat      | Modify | `MessageComposer` (attach button + picker), `MessageItem` (render previews) |
| openclaw-commune              | Modify | Add `artifactIds` to `commune_send_message` tool                            |

### Interface Contract

```typescript
// New type for artifact reference metadata (compact, for message display)
interface ArtifactRef {
  id: string;
  type: ArtifactType;
  title: string;
  summary: string | null;
  authorId: string;
  createdAt: string;
}

// Updated Message interface
interface Message {
  // ... existing fields
  artifactRefs?: ArtifactRef[]; // F058: referenced artifacts
}

// Updated create message request
POST /api/v1/channels/:channelId/messages
{
  content: string;
  fileIds?: string[];
  artifactIds?: string[];  // NEW: max 10 UUIDs
  nonce?: string;
  components?: unknown;
}

// Validation rules for artifactIds:
// - Each must be a valid UUID
// - Each artifact must exist and not be deleted
// - Each artifact.serverId must match the channel's serverId
// - Sender must have VIEW_ARTIFACTS permission
// - Max 10 artifact references per message
```

### Data Changes

```sql
-- Migration 0043: message_artifact_refs junction table
CREATE TABLE message_artifact_refs (
  message_id UUID NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  artifact_id UUID NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
  position SMALLINT NOT NULL DEFAULT 0,
  PRIMARY KEY (message_id, artifact_id)
);

CREATE INDEX idx_message_artifact_refs_artifact
  ON message_artifact_refs(artifact_id);
```

## Test Cases

### Functional (always)

| Scenario                       | Given                                                   | When                           | Then                                                         |
| ------------------------------ | ------------------------------------------------------- | ------------------------------ | ------------------------------------------------------------ |
| Send message with artifact ref | User with VIEW_ARTIFACTS, valid artifact in same server | Sends message with artifactIds | Message created, artifact refs linked, preview cards visible |
| Multiple artifact refs         | User selects 3 artifacts                                | Sends message                  | All 3 preview cards rendered in order                        |
| Max refs exceeded              | User tries to attach 11 artifacts                       | Validates                      | Error: max 10 artifact references                            |
| Remove staged artifact         | User has 2 staged artifacts                             | Clicks remove on one           | Chip removed, only 1 artifact sent                           |
| Click preview card             | Message with artifact ref                               | Clicks card                    | ArtifactViewer modal opens with full artifact                |
| Empty message with artifacts   | No text content, 1 artifact ref                         | Sends                          | Message created (artifact ref counts as content)             |

### Integration (M/L features)

| Scenario                  | Services Involved  | Assertion                                                                     |
| ------------------------- | ------------------ | ----------------------------------------------------------------------------- |
| End-to-end create + fetch | gateway, DB        | Message created with refs, fetching message returns populated ArtifactRef[]   |
| Batch loading             | gateway, DB        | Fetching 50 messages with refs uses ≤2 queries for artifact data              |
| WebSocket broadcast       | gateway, Redis, WS | message:new event includes artifactRefs array                                 |
| Message deletion cascade  | gateway, DB        | Deleting message removes junction rows                                        |
| Artifact deletion cascade | gateway, DB        | Deleting artifact cascade-removes junction rows, message renders without them |

### Security

| Scenario                     | Attack Vector                             | Expected Response                      |
| ---------------------------- | ----------------------------------------- | -------------------------------------- |
| No VIEW_ARTIFACTS permission | User without permission attaches artifact | 403                                    |
| Cross-server artifact        | Artifact from different server            | 400: artifact not found in this server |
| Non-existent artifact        | Random UUID in artifactIds                | 400: artifact not found                |
| Non-member attaches          | Non-server-member tries to attach         | 403 (existing auth middleware)         |
| Invalid UUID format          | Malformed artifactIds                     | 400 (zod validation)                   |

### Performance

| Scenario                    | Structural Assertion                                      |
| --------------------------- | --------------------------------------------------------- |
| Fetch 50 messages with refs | Artifact refs loaded in single batch query, not N+1       |
| Picker search               | Uses existing FTS index on artifacts.title + summary      |
| Large message list          | Junction table indexed on both message_id and artifact_id |

## Dependencies

- **Requires**: F045d (Artifact System), F051 (Channel-Scoped Artifacts), F009 (File Uploads — pattern reference)
- **Blocks**: None

## Open Questions

- None — all decisions made during interview
