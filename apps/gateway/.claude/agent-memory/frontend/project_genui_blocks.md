---
name: GenUI block component pattern
description: Pattern for GenUI block components in ComponentBlocks/ — types, interaction, CSS, no barrel exports needed
type: project
---

10 new GenUI block types implemented in `apps/web/src/components/ai/ComponentBlocks/`:

StatDeltaBlock, ComparisonBlock, TimelineBlock, StepperBlock, ApprovalBlock, DiffViewerBlock, SparklineRowBlock, PollBlock, ChecklistBlock, HeatmapCalendarBlock.

**Why:** These are GenUI block types defined in `packages/types/src/components/index.ts`. The lead wires them into ComponentRenderer.tsx (which the frontend agent must NOT touch).

**How to apply:**

- Types come from `@commune/types` — all 10 new types already existed there before component creation.
- CSS lives in a single shared `ComponentBlocks.module.css` — append new classes there, do NOT create per-block CSS files.
- No `index.ts` barrel export needed for individual blocks — they're imported directly into `ComponentRenderer.tsx` which the lead manages.
- Interaction dispatch (vote, approve, check) uses `useMessagesStore(s => s.sendComponentInteraction)` — NOT `useWebSocketStore.sendMessage`.
- `sendComponentInteraction(messageId, channelId, actionId, "button", optionalValues?)` is the signature.
- Each block receives `{ block, messageId, channelId }` props but some (Alert, Progress) only need `block`.
- Showcase HTML at `/Users/boris.wuensche/workspace/ai/private/better-chat/genui-showcase.html` is the visual reference for new block designs.
