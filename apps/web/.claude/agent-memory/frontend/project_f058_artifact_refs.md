---
name: F058 Artifact References in Messages — implementation notes
description: Key patterns established for attaching artifact refs to messages
type: project
---

F058 introduced artifact references in chat messages. Key patterns:

- `ArtifactRefPreviewConnected` wraps `ArtifactRefPreview` with store wiring (calls `getArtifact` + `selectArtifact` on click)
- `ArtifactPicker` popover: search is split — type-filter changes trigger a `useEffect` fetch, while text search is handled exclusively via 300ms debounce in the input handler (prevents double-fetch and lint exhaustive-deps warnings)
- `sendMessage` now accepts `artifactIds` as 4th param; when present (or fileIds), uses REST API path
- Staged artifact chips in composer use a `stagedArtifactMeta` map derived from `useArtifactStore` artifact list to resolve titles/types for display
- The `ArtifactPicker` is placed inside an `artifactPickerWrapper` div (mirrors `emojiPickerWrapper`) for absolute positioning above the button

**Why:** Design brief at `docs/designs/F058/design-brief.md` drove all token choices.
