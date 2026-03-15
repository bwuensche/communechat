---
name: Store split — messages.ts extraction (2026-03)
description: Pin, upload, and agent status state extracted from messages.ts into dedicated stores
type: project
---

`messages.ts` was a 1700+ line god store. Three domains were extracted:

**New stores:**

- `apps/web/src/stores/pins.ts` — `usePinStore` — pinnedMessages, pinnedMessagesLoading, fetchPinnedMessages, pinMessageInCache, unpinMessageFromCache, WS handlers
- `apps/web/src/stores/uploads.ts` — `useUploadStore` — uploadingFiles (UploadProgress[]), addUpload, markUploadComplete, markUploadFailed, clearUploadProgress
- `apps/web/src/stores/agentStatus.ts` — `useAgentStatusStore` — agentStatuses Map, handleAgentStatusUpdate (with min display timer), cleanupStaleAgentStatuses

**What stayed in messages.ts:**

- `showPinnedPanel: Map<string, boolean>` — kept here because App.tsx (lead-owned, cannot be touched) reads it from useMessagesStore. togglePinnedPanel in messages.ts updates this local state AND calls usePinStore.fetchPinnedMessages when needed.
- `togglePinnedPanel`, `pinMessage`, `unpinMessage` — these update the messages array AND delegate to usePinStore for the pin cache.
- `handleAgentStatusUpdate` — thin delegate to useAgentStatusStore.
- All WS handler setup remains in setupMessageHandlers().

**Consumer updates:**

- PinnedMessageBanner: pinnedMessages from usePinStore, togglePinnedPanel + jumpToMessage from useMessagesStore
- PinnedMessagesPanel: pinnedMessages/pinnedMessagesLoading/fetchPinnedMessages from usePinStore, unpinMessage + jumpToMessage from useMessagesStore
- ChannelHeader: pinnedMessages from usePinStore, togglePinnedPanel from useMessagesStore
- MessageList: fetchPinnedMessages from usePinStore
- TypingIndicator: agentStatuses from useAgentStatusStore

**Test updates:**

- messages.test.ts: removed uploadingFiles/pinnedMessages/pinnedMessagesLoading/agentStatuses from beforeEach setState, added useAgentStatusStore.setState reset, changed agentStatuses assertions to use useAgentStatusStore.getState()

**Why:** App.tsx is lead-owned, cannot be modified. So showPinnedPanel must remain accessible from useMessagesStore.
**How to apply:** When adding new pin/upload/agentStatus features, use the new dedicated stores. If App.tsx needs new state, either add a thin proxy in messages.ts or ask lead to wire it.
