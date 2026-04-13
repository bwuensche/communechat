---
name: Comment policy for this codebase
description: Which comments to remove vs keep during simplification reviews
type: feedback
---

Remove:

- File-level feature-tag comments (`// F060: Agent Binding Service`) — no value to readers
- Section-banner dividers (`// === ... ===`) — structure is evident from code
- Numbered step comments (`// 1. Check permission`) — narrate WHAT not WHY
- JSDoc blocks on route handlers that just restate the Zod schema and error code list
- Inline JSX comments that restate the adjacent element name (`{/* Header */}`, `{/* Empty state */}`)

Keep:

- Comments that explain WHY a non-obvious choice was made (e.g., "DMs are cross-server, so only existence is verified")
- Comments that explain WHY a field is disabled in a particular mode ("read-only in edit mode")
- Comments that warn about a gotcha (e.g., "Cascade deletes the agents row and member row")

**Why:** These narrating comments add noise and drift out of sync with the code. Only non-obvious WHY comments earn their keep.
