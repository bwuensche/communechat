# Feature: GenUI Overhaul — SSE Streaming + Expanded Components + Progressive Rendering

**ID**: F050 | **Status**: ✅ Done | **Priority**: P1 | **Size**: XL

## What

Major overhaul of the GenUI system (F044) adding SSE-based component streaming, 17 new block types, 3 new action elements, progressive skeleton rendering, and agent identity on component messages.

## Why

- F044's static pattern has 7 block types with REST-based streaming where components only appear after the agent finishes — users wait 2-5s seeing nothing
- Progressive skeleton rendering reduces perceived latency by 4-13x
- Expanded component catalog enables richer agent UX (task cards, progress indicators, alerts, collapsible content)
- Agent identity helps users distinguish which agent produced which UI

## Acceptance Criteria

- [x] **SSE streaming endpoint**: `POST /channels/:channelId/messages/stream/sse` accepts NDJSON events, streams component blocks progressively
- [x] **17 new block types**: card, list, progress, alert, badge-group, accordion, svg, stat-delta, comparison, timeline, stepper, approval, diff-viewer, sparkline-row, poll, checklist, heatmap-calendar — all validated server-side and rendered client-side
- [x] **3 new action elements**: text-input, checkbox, button-group — with interaction events
- [x] **Agent identity**: Component containers show agent badge (colored dot + name), tinted background, colored left border
- [x] **Trust cues**: Buttons can display hint text below label via `trustCue` field
- [x] **Progressive rendering**: Skeleton → filling → complete transitions via `streamingComponents` state
- [x] **New WS events**: `message:streaming:component:start` and `message:streaming:block` for progressive delivery
- [x] **Backward compatible**: REST streaming endpoints unchanged, old component messages render identically
- [x] **Block IDs**: Optional `id` field on all block types for targeted updates via `blockUpdates`
- [x] **Block-level patching**: PATCH endpoint supports `blockUpdates` array to merge fields into specific blocks by ID
- [x] **SVG animation recording**: Browser-native WebM recording of animated SVGs via MediaRecorder + canvas capture
- [x] **Design system compliant**: All styles use CSS variables, agent palette as OKLCH colors

## Technical Approach

### Architecture

```
Agent ─── SSE (NDJSON) ──→ Gateway ─── Redis pub/sub ──→ WS ──→ Browser
                             │
                    Validates, accumulates,
                    throttles, publishes
                    per-block WS events
```

### SSE Event Protocol (Agent → Gateway)

```typescript
{ event: "stream:start" }
{ event: "text:delta", data: { delta: string } }
{ event: "component:start", data: { container?: ContainerStyle, text?: string } }
{ event: "block:add", data: { type: string, ...initialFields } }
{ event: "block:delta", data: { index: number, field: string, value?: unknown, append?: boolean } }
{ event: "block:end", data: { index: number } }
{ event: "component:end" }
{ event: "stream:end" }
{ event: "stream:error", data: { message: string } }
```

### New Block Types

| Block Type         | Purpose                 | Key Fields                                                                 |
| ------------------ | ----------------------- | -------------------------------------------------------------------------- |
| `card`             | Structured info display | title, subtitle, thumbnail, body (md, 2000), footerActions (max 5)         |
| `list`             | Ordered/unordered lists | style, items (max 20) with text, description, icon, accessory              |
| `progress`         | Progress bars           | label, value (0-100), status, variant                                      |
| `alert`            | Semantic notifications  | severity (info/warning/success/error), title, text (2000)                  |
| `badge-group`      | Tag/status chips        | badges (max 20) with label, color                                          |
| `accordion`        | Collapsible sections    | sections (max 10) with title, content (md, 4000), defaultOpen              |
| `svg`              | SVG diagrams/visuals    | content (50KB), viewBox, width, maxHeight, animationBehavior, alt          |
| `stat-delta`       | KPI metrics grid        | stats (max 12) with label, value, delta, unit; columns (2/3/4)             |
| `comparison`       | Head-to-head comparison | subjectA/B with label/avatar, attributes (max 10), verdict                 |
| `timeline`         | Event timeline          | events (max 20) with timestamp, label, status, actor, tags; liveCursor     |
| `stepper`          | Multi-step wizard       | steps (max 8) with label, status; currentStep                              |
| `approval`         | Approval gate           | title, summary, codePreview (8000), approveAction/rejectAction, status     |
| `diff-viewer`      | Code diff               | lines (max 100) with type, content, lineNos; filename, additions/deletions |
| `sparkline-row`    | Sparkline metrics       | metrics (max 6) with label, value, sparkline data (max 100pts), trend      |
| `poll`             | Live voting             | question (500), options (max 10), voteAction, totalVotes, status           |
| `checklist`        | Gated task list         | items (max 20) with label/checked/required, checkAction, submitAction      |
| `heatmap-calendar` | Activity calendar       | data (max 366) with date/value, colorScheme, summary                       |

### New Action Elements

| Element        | Purpose                  | Interaction Kind                            |
| -------------- | ------------------------ | ------------------------------------------- |
| `text-input`   | Inline text collection   | `text-input` with values: [inputValue]      |
| `checkbox`     | Toggle for confirmations | `checkbox` with values: [String(checked)]   |
| `button-group` | Radio-style selection    | `button-group` with values: [selectedValue] |

### Components Affected

| Component              | Change | Details                                                                                                                                           |
| ---------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| packages/types         | Modify | 7 block types (incl. svg), 3 elements, AgentIdentity, trustCue, block IDs, interaction kinds                                                      |
| packages/design-system | Modify | Agent palette (8 OKLCH colors), shimmer/streaming animations                                                                                      |
| apps/gateway           | New    | `sse-stream-processor.ts`, `sse-stream-routes.ts`                                                                                                 |
| apps/gateway           | Modify | pubsub (2 new events), connection-manager, index.ts, component-validation                                                                         |
| apps/web               | New    | 10 component files, StreamingComponentRenderer, SkeletonBlock, SkeletonSvg                                                                        |
| apps/web               | Modify | ComponentRenderer (agent identity + 7 cases), ActionsBlock (3 cases), ButtonElement (trust cue), messages store (streaming handlers), MessageItem |

### Validation Rules (New)

| Rule                  | Limit        |
| --------------------- | ------------ |
| Card body             | 2,000 chars  |
| Card footer actions   | 5            |
| List items            | 20           |
| Alert text            | 2,000 chars  |
| Badges                | 20           |
| Accordion sections    | 10           |
| Accordion content     | 4,000 chars  |
| Trust cue             | 200 chars    |
| Button group options  | 10           |
| SVG content           | 50,000 chars |
| Stat-delta items      | 12           |
| Comparison attributes | 10           |
| Timeline events       | 20           |
| Stepper steps         | 8            |
| Approval code preview | 8,000 chars  |
| Diff lines            | 100          |
| Sparkline metrics     | 6            |
| Sparkline data points | 100          |
| Poll question         | 500 chars    |
| Poll options          | 10           |
| Checklist items       | 20           |
| Heatmap data points   | 366          |

## Test Cases

| Scenario                | Given                                                       | When               | Then                                                   |
| ----------------------- | ----------------------------------------------------------- | ------------------ | ------------------------------------------------------ |
| New block rendering     | Message with card/list/progress/alert/badge-group/accordion | Loaded in UI       | All blocks render correctly                            |
| Agent identity          | Message with agentIdentity in container                     | Rendered           | Badge dot + name, colored border, tinted background    |
| Trust cue               | Button with trustCue field                                  | Rendered           | Italic hint text below button                          |
| New action elements     | Actions with text-input/checkbox/button-group               | User interacts     | Interaction events sent with correct kind/values       |
| SSE streaming           | Agent opens SSE connection, sends NDJSON events             | Events processed   | Blocks stream progressively via WS                     |
| Progressive rendering   | Component streaming active                                  | Blocks arrive      | Skeleton → partial → complete transitions              |
| Backward compatibility  | Old F044 component message                                  | Loaded             | Renders exactly as before                              |
| SVG block rendering     | Message with svg block (diagram/animation)                  | Loaded in UI       | SVG rendered safely, animations respect reduced-motion |
| SVG sanitization        | SVG with script tags, event handlers, foreignObject         | Processed          | Malicious content stripped, safe SVG displayed         |
| Block-level update      | Message with blocks with IDs, PATCH with blockUpdates       | PATCH sent         | Only targeted blocks updated, others unchanged         |
| Block update validation | PATCH with blockUpdates exceeding 50KB SVG limit            | PATCH sent         | 400 error with validation message                      |
| SVG animation record    | Animated SVG block in message                               | User clicks Record | WebM file captured and downloadable                    |
| Validation              | Agent sends > 20 badges                                     | POST message       | 400 error                                              |
| Stream error            | Agent disconnects mid-stream                                | Connection drops   | Message finalized with accumulated content             |

## Files Created

- `apps/gateway/src/modules/messages/sse-stream-processor.ts` — NDJSON event processing, state accumulation, throttled WS publish
- `apps/gateway/src/modules/messages/sse-stream-routes.ts` — SSE endpoint with Hono streamSSE
- `apps/web/src/components/ai/ComponentBlocks/useSvgRecorder.ts` — Hook: SVG → Canvas → MediaRecorder → WebM blob
- `apps/web/src/components/ai/ComponentBlocks/SvgRecordingModal.tsx` — Recording UI modal with duration selector and download
- `apps/web/src/components/ai/ComponentBlocks/CardBlock.tsx`
- `apps/web/src/components/ai/ComponentBlocks/ListBlock.tsx`
- `apps/web/src/components/ai/ComponentBlocks/ProgressBlock.tsx`
- `apps/web/src/components/ai/ComponentBlocks/AlertBlock.tsx`
- `apps/web/src/components/ai/ComponentBlocks/BadgeGroup.tsx`
- `apps/web/src/components/ai/ComponentBlocks/AccordionBlock.tsx`
- `apps/web/src/components/ai/ComponentBlocks/TextInputElement.tsx`
- `apps/web/src/components/ai/ComponentBlocks/CheckboxElement.tsx`
- `apps/web/src/components/ai/ComponentBlocks/ButtonGroupElement.tsx`
- `apps/web/src/components/ai/ComponentBlocks/StreamingComponentRenderer.tsx`
- `apps/web/src/components/ai/ComponentBlocks/SvgBlock.tsx`
- `apps/web/src/components/ai/ComponentBlocks/skeletons/SkeletonBlock.tsx`
- `apps/web/src/components/ai/ComponentBlocks/skeletons/SkeletonSvg.tsx`
- `apps/web/src/components/ai/ComponentBlocks/skeletons/Skeleton.module.css`
- `apps/web/src/hooks/useIntersectionObserver.ts`
- `apps/web/src/components/ai/ComponentBlocks/StatDeltaBlock.tsx`
- `apps/web/src/components/ai/ComponentBlocks/ComparisonBlock.tsx`
- `apps/web/src/components/ai/ComponentBlocks/TimelineBlock.tsx`
- `apps/web/src/components/ai/ComponentBlocks/StepperBlock.tsx`
- `apps/web/src/components/ai/ComponentBlocks/ApprovalBlock.tsx`
- `apps/web/src/components/ai/ComponentBlocks/DiffViewerBlock.tsx`
- `apps/web/src/components/ai/ComponentBlocks/SparklineRowBlock.tsx`
- `apps/web/src/components/ai/ComponentBlocks/PollBlock.tsx`
- `apps/web/src/components/ai/ComponentBlocks/ChecklistBlock.tsx`
- `apps/web/src/components/ai/ComponentBlocks/HeatmapCalendarBlock.tsx`

## Files Modified

- `packages/types/src/components/index.ts` — All new type definitions (incl. SvgBlock)
- `packages/design-system/src/css/tokens.css` — Agent palette + streaming animations
- `apps/gateway/src/platform/pubsub.ts` — 2 new WS event types
- `apps/gateway/src/ws/connection-manager.ts` — New event types in CHANNEL_SCOPED_TYPES
- `apps/gateway/src/index.ts` — SSE routes mounted
- `apps/gateway/src/modules/messages/component-validation.ts` — 7 block + 3 element validators (incl. validateSvgBlock), exported `validateBlock` for block-level patching
- `apps/web/src/lib/sanitize.ts` — DOMPurify SVG sanitization (sanitizeSVG) with tag/attribute whitelist
- `apps/web/src/components/ai/ComponentBlocks/ComponentRenderer.tsx` — Agent identity + 6 new block cases
- `apps/web/src/components/ai/ComponentBlocks/ComponentRenderer.module.css` — Agent badge + error styles
- `apps/web/src/components/ai/ComponentBlocks/ActionsBlock.tsx` — 3 new element dispatch
- `apps/web/src/components/ai/ComponentBlocks/ButtonElement.tsx` — Trust cue rendering
- `apps/web/src/components/ai/ComponentBlocks/ComponentBlocks.module.css` — All new component styles
- `apps/web/src/components/ai/ComponentBlocks/index.ts` — Barrel exports
- `apps/web/src/components/chat/MessageItem/MessageItem.tsx` — StreamingComponentRenderer integration
- `apps/web/src/stores/messages.ts` — streamingComponents state, 2 new handlers, WS wiring, staleness cleanup
- `apps/gateway/src/modules/messages/service.ts` — `applyBlockUpdates()` for block-level patching, `updateMessage()` extended with `blockUpdates` parameter
- `apps/gateway/src/modules/messages/routes.ts` — PATCH handler extracts `blockUpdates` from body
- `apps/web/src/components/ai/ComponentBlocks/ComponentBlocks.module.css` — Recording modal styles
- `apps/web/src/components/chat/MessageItem/MessageItem.tsx` — "Record Animation" button in message actions

## Dependencies

- **Requires**: F044 (GenUI Component Messages), F004 (Real-time Messaging)
- **Enables**: Progressive agent UX, richer agent dashboards, streaming component workflows, live-updating SVG dashboards, shareable animation recordings
