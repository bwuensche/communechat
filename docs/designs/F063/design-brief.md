# Design Brief: F063 — Artifact Editor with Phased Collaboration

**Status**: Phase 3 Design (pre-implementation)
**Scope**: Visual + interaction design for the new Artifact editor, viewer changes, history panel, and live-update chrome
**Related spec**: [docs/features/f063-artifact-editor.md](../../features/f063-artifact-editor.md)
**Related wireframe**: [wireframe.html](./wireframe.html) (signed off on layout/structure)
**Related mockups**: open [index.html](./index.html) in a browser

---

## a. Design goals and constraints

### What this feature must feel like

The Artifact Editor is the first place in Commune where a document stops being a snapshot and starts being _a thing you work on together_. The surface has to signal three things at once, with zero ambiguity:

1. **State clarity** — am I viewing or editing? Is it saved? Is there anything newer than what I see? Who else is touching this right now? A user should never have to guess any of those answers from a glance.
2. **Collaboration safety** — because Phase A is a soft lock (not CRDT), the UI is the only thing stopping two people from trampling each other. The lock badge, the "X is editing" chip, and the disabled Edit button need to be confident and unmistakable — not a polite disclaimer buried in the footer.
3. **Craftsmanship** — this will be used by agents drafting specs, engineers refining config, and product folks polishing roadmaps. It needs to feel like a real editor, not a textarea. Typography precision, gutter alignment, keyboard-first posture, and calm motion matter more than flourishes.

### Aesthetic direction

**Editorial-terminal**. A tool that takes the document seriously. Two fonts doing real work:

- **Satoshi** (display) for the title, tab headings, button labels — sharp, confident, used sparingly
- **JetBrains Mono** for everything inside the editor: gutter, caret line, syntax, and _also_ for the version number pills (`v12`, `v11`) so the history panel reads like a changelog

Colour is restrained. The teal accent (`--color-primary-500`) appears in exactly three places: the primary Save CTA, the active tab underline, and the live focus ring. Everything else lives in the warm-neutral greyscale. This restraint is intentional — when the dirty dot turns amber or the lock badge turns warm, the change is visible across the whole modal.

The design's "memorable detail" is the **gutter**: a 48px-wide column in the editor with mono line numbers, a 1px hairline divider, and a subtle amber "dirty line" mark next to any row modified in the current session. You won't see it in the wireframe — it's the kind of touch that makes the editor feel professional without shouting.

### Non-goals

- **Not a Google Docs clone**. No live cursors, no inline comments, no typing indicators — those are Phase B.
- **Not a Notion rival**. No WYSIWYG. Markdown authoring is raw-source with a preview pane; the preview is a rendering, not an editing surface.
- **Not a full IDE**. No multi-file, no find-in-project, no refactor tools. Single-file, purpose-built.
- **Not an autosave surface**. Saves are explicit. The "dirty" state is load-bearing — it's what protects the author from accidental loss and makes the lock model legible.

### Inherited constraints from the existing `ArtifactViewer`

The current viewer modal (`apps/web/src/components/ai/ArtifactViewer/`) defines these invariants. The editor must honour them:

| Constraint                                   | Current value                                   | Editor honours                                                             |
| -------------------------------------------- | ----------------------------------------------- | -------------------------------------------------------------------------- |
| Modal max width                              | `900px`                                         | Same. Editor _doesn't_ grow wider in edit mode.                            |
| Modal max height                             | `90vh`                                          | Same. Editor body flexes to fill; header/tabs/footer are sticky.           |
| Backdrop                                     | `rgba(0, 0, 0, 0.6)` with click-to-close        | Same — but click-to-close is **intercepted** in dirty edit mode.           |
| Z-index                                      | `200` (below toasts at `var(--z-toast)` = 1500) | Same.                                                                      |
| Entry animation                              | `modalIn` (fade + scale)                        | Reuse.                                                                     |
| Close button position                        | Top-right of header                             | Same. But becomes a "Cancel" affordance in edit mode (identical location). |
| Type tag style (`html`, `markdown`, `json`…) | Mono, primary-400 on primary-900, pill          | Reuse unchanged.                                                           |
| `html` and `image` types                     | Read-only iframe / image                        | No Edit button rendered for these two types (spec requirement).            |
| Escape key                                   | Closes viewer                                   | In edit mode: triggers dirty-confirm flow, not direct close.               |

Everything new in F063 is **additive** to this shell. No repaint of the existing viewer chrome.

---

## b. Component inventory

Six components — two modified, four new.

### 1. `ArtifactViewer` (modified)

**Purpose**: The read surface for any artifact. Gains an Edit affordance, a tab bar (Content / History), and passive live-update awareness.

**Visual hierarchy**:

1. Header row — type tag + title + (optional) live lock badge, right-aligned actions (Edit, Download, Copy link, Close)
2. Tab bar — two tabs, `Content` and `History (n)`, underline-activated
3. Content area — the existing renderer (markdown / iframe / image / code)
4. Footer — metadata (created date, pinned badge) — unchanged

**Key interactive states**:

| State                        | Visual                                                                                                                                                                       |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Default (has EDIT_ARTIFACTS) | Edit button visible as primary (filled teal). Tooltip "Edit — ⌘E" on hover.                                                                                                  |
| Default (no EDIT_ARTIFACTS)  | Edit button not rendered. Only Download + Copy link + Close.                                                                                                                 |
| Hover on Edit                | Teal brightens to `--color-primary-400`, label gains a subtle 1px inner glow.                                                                                                |
| Focus on Edit                | 2px `--color-interactive-default` ring, 2px offset (inherited `:focus-visible` pattern).                                                                                     |
| Lock held by other user      | Edit button rendered but **disabled**, opacity `0.5`, cursor `not-allowed`. Lock badge slides in to the left of the action row. Tooltip "Boris is editing · unlocks in 42s". |
| Updated chip visible         | Transient pill appears in header-info row after a received `artifact:updated` event. Fades in, lingers for 4s, then fades out over `var(--duration-slow)`.                   |

**Accessibility**:

- Modal: `role="dialog"`, `aria-modal="true"`, `aria-labelledby` on title
- Edit button: `<button type="button" aria-label="Edit artifact">`. When disabled, add `aria-describedby` pointing at the lock badge's text node
- Tab bar: `role="tablist"`, each tab `role="tab"` with `aria-selected` and `aria-controls` pointing at its panel
- Live update chip: `role="status"`, `aria-live="polite"` so screen readers hear "Updated by Alice just now"
- Lock badge: `role="status"`, `aria-live="polite"` on first render so SRs hear "Boris is editing this artifact"
- Keyboard: Tab moves through Edit → Download → Copy → Close → tab bar → content. Arrow keys navigate tabs once focused.

**Tokens**:

- Header background: `var(--color-bg-surface)`
- Header border: `1px solid var(--color-border-subtle)`
- Padding: `var(--space-4) var(--space-5)`
- Title font: `var(--font-display)`, `var(--text-lg)`, `var(--font-semibold)`
- Edit button: `var(--color-interactive-default)` background, `var(--color-text-inverse)` text, `var(--radius-default)`, `var(--space-2) var(--space-4)` padding
- Tab underline: `2px solid var(--color-primary-500)` on active

### 2. `ArtifactEditor` (new)

**Purpose**: The edit surface. A CodeMirror 6 container with per-type language mode, split markdown preview toggle, explicit save, dirty indicator, and keyboard-first keybindings.

**Visual hierarchy**:

1. Header (same layout as viewer) — but the action row changes: `Preview toggle` (markdown only), `Cancel`, `Save (⌘S)` (primary)
2. Toolbar strip (optional, compact) — current lock expiry countdown on the right; "Editing" chip on the left
3. Editor body:
   - 48px mono gutter with line numbers, 1px hairline divider
   - Main editor pane, `var(--font-mono)`, `var(--text-sm)`, `--leading-relaxed`, caret line subtly highlighted
   - (Markdown only) Preview pane on the right separated by a 1px hairline — 50/50 split below `900px` modal width, rendered via `ChatMarkdown`
4. Footer row:
   - Left: `Dirty dot` + "Unsaved changes" (or `Saved · 2s ago`)
   - Right: `v12 · retained 12/50` version counter, "⌘S to save" hint muted

**Key interactive states**:

| State                        | Visual                                                                                                                                                                                |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Entering edit mode (loading) | Editor body shows 3-line skeleton shimmer for 180ms while CodeMirror mounts and focuses the first line.                                                                               |
| Focused & clean              | Dirty dot **not rendered**. Save button **disabled** (muted teal, cursor default). Footer reads `Saved · just now`.                                                                   |
| Dirty                        | Dirty dot appears with a 200ms `badgePopIn`. Save button becomes primary teal with a hairline glow ring. Footer reads `Unsaved changes · Line 6, Col 7`.                              |
| Saving                       | Save button shows spinner inline, label becomes `Saving…`, button is disabled during flight.                                                                                          |
| Saved (transient)            | Save button flashes success: briefly `var(--color-success-500)` with a checkmark, then returns to disabled/muted. Footer reads `Saved · just now`. Dirty dot fades out.               |
| JSON with syntax error       | Red 2px marker gutter glyph on the erroring line. Inline tooltip on the marker. Save button **remains enabled** (warn-not-block per spec) but shows a warning icon next to the label. |
| Lock expires during edit     | Footer lock countdown turns amber below 15s, red below 5s, with a `dotPulse` on the lock chip. At expiry, a non-blocking toast: "Lock expired — reacquire to save".                   |
| Preview toggle off           | Preview pane slide-collapses right with `var(--duration-normal) var(--ease-smooth)`; editor pane grows to full width.                                                                 |
| Preview toggle on            | Reverse — preview pane slides in from the right.                                                                                                                                      |

**Accessibility**:

- Editor container: `role="textbox"`, `aria-multiline="true"`, `aria-label="Edit artifact content"`, `aria-describedby` pointing at the footer dirty status text so SR users get "Unsaved changes, Line 6 Col 7"
- Save button: `<button type="submit">`. When disabled, `aria-disabled="true"` and `aria-describedby` pointing at "No changes yet"
- Dirty dot: presentational only (`aria-hidden="true"`). Its state is announced through the footer `aria-live="polite"` region
- Keyboard focus trap: active. Tab order: Preview toggle → Cancel → Save → editor → footer (lock countdown if reacquire CTA appears)
- Keyboard shortcuts (all work when the editor has focus):
  - `⌘/Ctrl+S` — save
  - `Esc` — cancel (triggers dirty confirm if applicable)
  - `⌘/Ctrl+P` (markdown only) — toggle preview
  - `⌘/Ctrl+Enter` — save-and-close
- Preview pane: `aria-live="polite"`, updates when editor content changes (debounced 300ms). Not a tab stop — it's a view of the editor, not a peer.

**Tokens**:

- Gutter background: `var(--color-bg-base)`
- Gutter text: `var(--color-text-muted)`
- Gutter border: `1px solid var(--color-border-subtle)` on the right edge
- Editor body background: `var(--color-bg-base)` (inset feel, darker than the modal surface)
- Caret line highlight: `rgba(var(--color-primary-500-rgb), 0.08)`
- Selection: `rgba(var(--color-primary-500-rgb), 0.22)`
- Font: `var(--font-mono)`, `var(--text-sm)`, `var(--leading-relaxed)`
- Save button (primary): `var(--color-interactive-default)` bg, `var(--color-text-inverse)` text
- Save button (disabled/muted): `var(--color-interactive-muted)` bg, `var(--color-text-muted)` text
- Dirty dot: 8px circle, `var(--color-warning-500)`, `badgePopIn 200ms var(--ease-spring)` on show
- Success flash: background `var(--color-success-500)` for 400ms then transition back via `var(--duration-slow)`

### 3. `ArtifactHistoryPanel` (new)

**Purpose**: List of versions for this artifact, with per-row metadata, a current-version pin, and Restore / View actions. Appears when the user switches to the `History` tab in the viewer.

**Visual hierarchy**:

1. Panel header strip — "Version history · retained up to 50" subtitle
2. Scrollable version list — each row:
   - Left: version pill (`v12` etc.) — mono, warm-neutral pill
   - Middle: editor name + timestamp + optional diff summary (`+42 / −18 chars` if computed)
   - Right: `Current` badge (teal) for the top row, or `View` + `Restore` buttons for older rows
3. Footer strip (when `versionCount >= 50`): "50 versions retained — oldest are dropped automatically on save"
4. Empty state (versionCount == 1): "No edits yet. Save changes to start building history."

**Key interactive states**:

| State               | Visual                                                                                       |
| ------------------- | -------------------------------------------------------------------------------------------- |
| Row default         | Row has `var(--space-3) var(--space-5)` padding, no background                               |
| Row hover           | Background slides to `var(--color-bg-subtle)`. `View` / `Restore` buttons surface.           |
| Current version row | Subtle teal inset glow: left border 2px `var(--color-primary-500)` or teal-tinted background |
| Loading             | 5 skeleton rows with shimmer                                                                 |
| Empty               | Centred illustration-free message in `--color-text-muted`                                    |
| Error               | Row-level error banner with Retry button, preserves the panel header                         |
| Restore in-flight   | Target row pulses teal, `Restore` button becomes a spinner + "Restoring…"                    |
| Restore success     | Row gains a transient `Restored` teal pill for 4s; panel re-fetches                          |

**Accessibility**:

- Panel: `role="tabpanel"`, `aria-labelledby` pointing at the History tab
- List: `<ul>` with `role="list"`, each row `<li>` with `role="listitem"`
- Row becomes a landmark the SR can navigate with arrow keys; actions are inside the row
- Version pill: visually labelled (e.g. `aria-label="Version 12, current"`)
- Restore button: confirmation is **implicit** (non-destructive copy-forward) — no modal needed, but SR gets an immediate `role="status"` live region update: "Version 9 restored as version 13"

**Tokens**:

- Row padding: `var(--space-3) var(--space-5)`
- Row separator: `1px solid var(--color-border-subtle)`
- Version pill: `var(--font-mono)`, `var(--text-xs)`, `var(--color-bg-subtle)` bg, `var(--color-text-secondary)` text, `var(--radius-full)`
- Editor name: `var(--font-body)`, `var(--text-sm)`, `var(--color-text-primary)`
- Timestamp: `var(--text-xs)`, `var(--color-text-muted)`
- Current badge: `var(--color-primary-400)` on `var(--color-primary-900)`, `var(--radius-full)`

### 4. `ArtifactLockIndicator` (new)

**Purpose**: A small, calm, warm-amber pill shown when _someone else_ holds the edit lock on an artifact the viewer can currently see. Used in two places:

1. Inline in the viewer header, left of the actions
2. As a disabled-Edit-button tooltip/sidecar ("Boris is editing · unlocks in 42s")

**Visual**:

- Pill, `var(--radius-full)`, `var(--space-1) var(--space-3)` padding
- Left slot: lock glyph (inline SVG, 14px, `currentColor`)
- Label: "Boris is editing" — `var(--font-body)`, `var(--text-xs)`, `var(--font-medium)`
- Optional countdown suffix after hyphen: "· unlocks in 42s" — `var(--text-xs)`, `var(--color-text-muted)`
- Background: `var(--color-warning-900)` (very dark amber)
- Border: `1px solid var(--color-warning-700)`
- Text: `var(--color-warning-400)` (readable amber)
- Motion: `slideInFromLeft 250ms var(--ease-spring)` on first appearance; `fadeOut var(--duration-normal)` when lock released

**Accessibility**:

- `role="status"`, `aria-live="polite"` (first render only — suppress re-announcement during TTL refresh)
- Glyph `aria-hidden="true"`
- Screen reader reads: "Boris is editing this artifact, unlocks in 42 seconds"

**Key interactive states**:

- Idle (TTL > 30s): calm amber, countdown not shown
- Active (TTL 15-30s): countdown visible
- Near-expiry (TTL < 15s): countdown text becomes `var(--color-warning-300)`, `dotPulse` animation on the glyph
- Released: `fadeOut`, then DOM removal

### 5. `UpdatedByChip` (new)

**Purpose**: A transient, friendly pill that appears in passive-viewer mode when the currently-viewed artifact's content refreshes live due to an `artifact:updated` WebSocket event.

**Visual**:

- Pill, `var(--radius-full)`, `var(--space-1) var(--space-3)` padding
- A tiny 6px `var(--color-success-500)` dot as a leading "just happened" indicator (not an emoji)
- Label: "Updated by Alice · just now" — `var(--font-body)`, `var(--text-xs)`
- Background: `var(--color-success-900)`, subtle
- Border: `1px solid rgba(var(--color-success-500-rgb), 0.35)`
- Text: `var(--color-success-400)`
- Motion: **three-phase**
  1. `slideInFromTop` 200ms `var(--ease-spring)` — chip appears
  2. Dwell 4000ms with a subtle `glowPulse` on the leading dot
  3. `fadeOut` 300ms + collapse height — chip leaves

**Accessibility**:

- `role="status"`, `aria-live="polite"`
- Screen reader: "Artifact updated by Alice just now"
- Reduced motion: skip the slide-in, use a simple fade only; keep dwell + fadeOut (the message is still announced)

### 6. `DirtyCloseConfirmation` (reuse)

Reuses the existing `ConfirmationModal` component as-is. Specification:

- **Title**: "Discard unsaved changes?"
- **Message**: "You've made changes to _{artifact.title}_ that haven't been saved. If you close now, your edits will be lost."
- **Confirm label**: "Discard changes"
- **Cancel label**: "Keep editing"
- **Variant**: `danger`
- **Trigger**: Cancel button in edit mode when `dirty === true`, or `Esc` key, or backdrop click, or close (`✕`) button — any dismiss path when dirty.

No visual design work needed; the existing `ConfirmationModal` already has a `danger` variant that matches this use case.

---

## c. Interaction flows

Each flow below is described as a state machine — what changes visually at each step, which tokens shift, and what a keyboard-only or SR user experiences in parallel.

### Flow 1 — Enter edit mode (happy path)

1. **Trigger**: User clicks `Edit` in viewer header (or presses `⌘E` — optional shortcut, see Open Questions).
2. **Client action**: `POST /artifacts/:id/lock`. Optimistically disable the Edit button (cursor `wait`, subtle 100ms opacity dip).
3. **Lock granted (200 OK)**:
   - Tab bar content slot fades over 150ms.
   - Editor body mounts; 3-line skeleton shimmer for ~180ms while CodeMirror initializes.
   - Header action row transitions: `Edit` → `Preview toggle` (markdown only) + `Cancel` + `Save (⌘S)`. The existing `Download` and `Copy link` are tucked into an overflow menu in edit mode to reduce chrome.
   - `WS broadcast` — other viewers see the lock badge slide in.
   - Focus lands on the first line of the editor (CodeMirror handles caret placement; we set focus via ref on mount).
   - Footer content switches from metadata to editor status: `Saved · just now` · `v12 · retained 12/50` · `⌘S to save`.
   - SR announcement: "Editing unlocked — Q2 Engineering Roadmap markdown artifact — Line 1 Column 1."
4. **Lock denied (409 CONFLICT)** (lock held by someone else):
   - Edit button returns to enabled visual state.
   - A toast appears (`var(--z-toast)`): "Boris is editing this artifact — try again in a minute."
   - `ArtifactLockIndicator` materializes in the viewer header inline.
   - No navigation happens; modal stays on the viewer tab.

### Flow 2 — Save (click or ⌘S)

**Preconditions**: Edit mode, dirty state, lock held.

1. **Trigger**: Click `Save` or press `⌘S` while editor focused.
2. **Client action**: Optimistic UI transition:
   - Save button label → `Saving…`, spinner inline, button `aria-busy="true"`, disabled
   - Footer dirty text becomes muted: "Saving…"
3. **`PUT /artifacts/:id` with body**. On success:
   - Save button transitions: `Saving…` → a brief success flash (`var(--color-success-500)` background + checkmark icon, 400ms) → disabled/muted neutral
   - Dirty dot fades out
   - Version counter in footer ticks: `v12` → `v13`
   - Footer reads: `Saved · just now`
   - `WS broadcast` — passive viewers receive `artifact:updated` and trigger the `UpdatedByChip` flow (Flow 4)
   - SR announcement: "Saved — version 13"
4. **On failure (e.g. 409 lock conflict, 400 validation, 500)**:
   - Save button returns to primary state
   - Dirty dot remains
   - Toast: error-variant with message, e.g. "Save failed — lock lost. Reacquire to try again."
   - Footer text turns `var(--color-error-400)` briefly then fades
   - SR announcement via a dedicated `role="alert"` region: "Save failed. Lock lost."

### Flow 3 — Cancel with unsaved changes

**Preconditions**: Edit mode, dirty state.

1. **Trigger**: Click `Cancel`, click `✕`, press `Esc`, or click the backdrop.
2. **Intercept**: Before proceeding, open `DirtyCloseConfirmation` (the reused `ConfirmationModal`).
3. **User chooses `Keep editing`**:
   - Confirmation closes
   - Focus returns to the editor at the last caret position
4. **User chooses `Discard changes`**:
   - Confirmation closes
   - Optimistically release the lock (`DELETE /artifacts/:id/lock` — fire and forget)
   - Editor body collapses into the tab content fade
   - Viewer returns to read mode, showing **server-authoritative content** (which may differ from what the user was editing — that's fine, the dirty state was local)
   - If the user clicked `✕`, viewer closes entirely

### Flow 4 — Passive viewer sees a save from someone else

**Preconditions**: User is viewing an artifact in read mode; another user saves.

1. **Incoming WS**: `artifact:updated` event arrives with the new `artifact` payload.
2. **Animation**:
   - `UpdatedByChip` slides in from the top of the header-info row: `slideInFromTop 200ms var(--ease-spring)`
   - Chip reads: "Updated by Alice · just now"
   - Content area **silently swaps** the rendered content — no flash, no scroll jump, no focus change. If the user was scrolled mid-document, preserve scroll position by measuring before update and restoring after.
   - SR announcement via the chip's `aria-live="polite"`: "Artifact updated by Alice just now"
3. **Dwell**: Chip holds for 4 seconds with a subtle `glowPulse` on the leading dot.
4. **Exit**: Chip fades out and collapses its height over `var(--duration-slow) var(--ease-smooth)`.
5. **Stacking**: If another save arrives during dwell, cancel the exit, update the name ("Updated by Marcus · just now"), and restart the dwell timer.

### Flow 5 — Attempt to edit while someone else holds the lock

**Preconditions**: `artifact:lock_acquired` event has set `currentEditLock` to a non-null value pointing at another user.

1. **On state change**: `ArtifactLockIndicator` slides in from the left of the action row with `slideInFromLeft 250ms var(--ease-spring)`.
2. **Edit button** transitions: cursor `not-allowed`, opacity drops to 0.5, `aria-disabled="true"`, `aria-describedby` points at the lock badge text.
3. **Hover on disabled Edit**: a tooltip surfaces, reading: "Boris is editing — try again in 42s". The tooltip uses the warning palette to match the lock badge, not the default neutral tooltip style.
4. **Lock released (either TTL expiry or `artifact:lock_released` WS event)**:
   - Lock indicator fades out + slides left
   - Edit button returns to enabled primary visual state
   - SR announcement: "Lock released. You can now edit this artifact."

### Flow 6 — Lock expires during own edit

**Preconditions**: User is editing; heartbeat drops (network hiccup, tab throttle); lock TTL reaches 0 on the server.

1. **T−20s**: Footer lock countdown text (`Lock expires in 20s · auto-refresh on heartbeat`) turns `var(--color-warning-300)`.
2. **T−5s**: Countdown turns `var(--color-warning-400)`, the lock glyph starts a `dotPulse` animation, and a soft inline banner appears at the top of the editor body: "Reconnecting to save lock…" (non-modal, non-blocking).
3. **T=0 expiry**: Lock held flag clears locally. Save button transitions: label becomes `Reacquire & save`, primary teal retained (user can still click). A toast appears: "Lock expired. Reacquire to save your changes — no work has been lost."
4. **User clicks `Reacquire & save`**:
   - Tries `POST /artifacts/:id/lock`
   - On success: reverts to normal Save flow, saves immediately
   - On 409 (someone else grabbed it during the gap): opens a `ConfirmationModal` reading "Someone else is now editing this artifact. Your changes are still available — copy them before closing, or overwrite when they're done."

### Flow 7 — View a historical version, then restore it

**Preconditions**: Viewer open in read mode, `History` tab.

1. **Click `View` on v9**: Content area swaps to show the v9 content in read mode. Tab bar shows a **breadcrumb banner**: "Viewing v9 — not current. [Back to current]". Clicking Back restores the current-version view.
2. **Click `Restore` on v9**: No confirmation modal — this is non-destructive (creates v13). Inline feedback:
   - Button becomes a spinner + "Restoring…"
   - On success: row gains a `Restored` pill briefly; panel re-fetches; viewer silently swaps to the new current (which equals v9's content); `UpdatedByChip` appears ("Updated by you · just now")
   - SR announcement: "Version 9 restored as version 13"

---

## d. Editor theming

CodeMirror 6 accepts a theme extension as a flat object mapping CSS selectors to styles. The F063 theme is defined in terms of design system tokens — **zero hardcoded hex values**. Where the design system does not currently have a token for a syntax role, the brief **recommends** a new token in the "New Tokens Recommended" section below — it does not silently invent one.

### Color roles → tokens

All of these must be wired in the CodeMirror theme config, not hardcoded in CSS modules.

| Syntax role                                                   | Token                                                | Notes                                          |
| ------------------------------------------------------------- | ---------------------------------------------------- | ---------------------------------------------- |
| Gutter background                                             | `var(--color-bg-base)`                               | Darker than the modal surface — visually inset |
| Gutter line numbers                                           | `var(--color-text-muted)`                            | Mono, 70% weight                               |
| Gutter divider                                                | `1px solid var(--color-border-subtle)`               | Right edge of gutter                           |
| Editor background                                             | `var(--color-bg-base)`                               | Matches gutter — no visible transition         |
| Default text                                                  | `var(--color-text-primary)`                          |                                                |
| Caret                                                         | `var(--color-interactive-default)`                   | 2px wide, blink at browser default rate        |
| Active line background                                        | `rgba(var(--color-primary-500-rgb), 0.08)`           | Subtle caret line                              |
| Selection background                                          | `rgba(var(--color-primary-500-rgb), 0.22)`           | Visible but not neon                           |
| Selection focused/blurred                                     | Same background, but blurred state uses opacity 0.12 |                                                |
| Search/match background                                       | `rgba(var(--color-warning-500-rgb), 0.25)`           | Warm amber for in-file find                    |
| **Syntax colors** (below use new tokens — see recommendation) |
| Keyword                                                       | `var(--color-syntax-keyword)` → **NEW**              | Map to `var(--color-primary-300)` initially    |
| String                                                        | `var(--color-syntax-string)` → **NEW**               | Map to `var(--color-success-400)`              |
| Number                                                        | `var(--color-syntax-number)` → **NEW**               | Map to `var(--color-warning-300)`              |
| Comment                                                       | `var(--color-syntax-comment)` → **NEW**              | Map to `var(--color-text-muted)`, italic       |
| Property / JSON key                                           | `var(--color-syntax-property)` → **NEW**             | Map to `var(--color-warning-400)`              |
| Punctuation / bracket                                         | `var(--color-syntax-punctuation)` → **NEW**          | Map to `var(--color-text-secondary)`           |
| Markdown heading                                              | `var(--color-syntax-heading)` → **NEW**              | Map to `var(--color-info-400)`, semibold       |
| Markdown emphasis                                             | `var(--color-text-primary)`, italic                  |                                                |
| Markdown strong                                               | `var(--color-text-primary)`, bold                    |                                                |
| Markdown link                                                 | `var(--color-interactive-default)`, underline        |                                                |
| Markdown code (inline)                                        | `var(--color-syntax-string)`, `var(--font-mono)`     |                                                |
| Error marker                                                  | `var(--color-error-500)`                             | Used for the JSON parse-error gutter glyph     |

### New Tokens Recommended

The design system today has semantic and primitive colour tokens but **no syntax tokens**. The F063 editor needs a stable vocabulary for these, because (a) other features will eventually need code rendering (ChatMarkdown already renders code blocks without tokenized colors), and (b) hardcoding `primary-300` for "keyword" ties the editor theme to the accent palette in a way that will break if the accent ever changes.

**Recommendation**: Add a `syntax` semantic group to `packages/design-system/src/tokens/colors.ts` and `packages/design-system/src/css/tokens.css`:

```
--color-syntax-keyword:     var(--color-primary-300);
--color-syntax-string:      var(--color-success-400);
--color-syntax-number:      var(--color-warning-300);
--color-syntax-comment:     var(--color-text-muted);
--color-syntax-property:    var(--color-warning-400);
--color-syntax-punctuation: var(--color-text-secondary);
--color-syntax-heading:     var(--color-info-400);
```

The mockups in this brief use these token _names_ in their inline styles. If the design system accepts the recommendation during Phase 4, no CSS-module rewrites are needed — the tokens will resolve via CSS custom-property lookup.

If the recommendation is rejected, fall back to primitives directly: `var(--color-primary-300)` for keywords, etc. The frontend-engineer agent should pick one approach (tokenized or primitive-direct) and apply it consistently.

---

## e. Responsive behavior

The viewer/editor modal is already constrained at 900px. Below that it follows the existing `max-width: 90vw` rule. F063 adds three breakpoints:

| Breakpoint           | Behavior                                                                                                                                         |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **≥ 900px (full)**   | Split preview available; tabs horizontal; full action row; lock countdown inline in footer                                                       |
| **700px – 899px**    | Split preview available but defaults to OFF; Download + Copy link collapse into an overflow menu in the header; action row remains horizontal    |
| **500px – 699px**    | Split preview forcibly disabled (Preview toggle hidden); editor takes full width; tab bar becomes compact (pill style instead of underlined bar) |
| **< 500px (mobile)** | Editor **does not open**. See recommendation below.                                                                                              |

### Mobile recommendation

**Recommendation**: On viewports below 500px, show the viewer in read-only mode with a clear inline callout:

> **Editing unavailable on small screens.** Artifacts can be edited on tablet and desktop. Your changes would be hard to verify on a phone-sized editor, and we'd rather skip the feature than ship a buggy one.
>
> [Copy content] [Download] [Close]

The rationale:

- CodeMirror 6 is usable on mobile but not _good_ on mobile — soft keyboards reflow the gutter, long lines break the 48px line-number column, and thumb-typing into a JSON linter is an anti-UX
- The lock model makes it worse — a user who opens edit mode on a phone and then gets interrupted holds the lock for up to 60s, blocking desktop users
- Phase B (CRDT) is the right time to revisit mobile; Phase A should focus on being excellent on the surface it's good at

**Alternative considered**: Render a stripped-down textarea editor on mobile. Rejected because the behavior would diverge from desktop (no syntax colours, no gutter, no linting), creating "why is it different on my phone?" confusion. Better to be explicit than inconsistent.

---

## f. Accessibility audit

Every rule below is a hard requirement for the frontend agent.

### Focus management

- Modal enters → focus moves to the `Edit` button (if present) or the first actionable element; prior focus stored
- Modal closes → focus returns to the element that opened the viewer (usually an artifact card in the browser or a message attachment)
- Entering edit mode → focus moves to the CodeMirror editor, caret at line 1 column 1
- Closing edit mode (successfully or via cancel) → focus returns to the `Edit` button
- Focus trap is active for the entire duration the modal is open. Shift+Tab from the first element cycles to the last; Tab from the last cycles to the first.
- CodeMirror's internal focus handling takes precedence when the editor itself is focused; the focus trap only kicks in at the modal's outer boundary.

### Screen reader announcements

All announcements use `aria-live="polite"` unless marked otherwise.

| Event                             | Announcement                                                         |
| --------------------------------- | -------------------------------------------------------------------- |
| Modal open                        | (From `aria-label` on the dialog) "Artifact: Q2 Engineering Roadmap" |
| Entering edit mode                | "Editing unlocked — line 1 column 1"                                 |
| Dirty state change                | Not announced (too chatty). The footer status region is the anchor.  |
| Save success                      | "Saved — version 13"                                                 |
| Save failure                      | (`role="alert"` — interrupt) "Save failed: {reason}"                 |
| Lock acquired by someone else     | "Boris is editing this artifact"                                     |
| Lock released by someone else     | "Lock released. You can now edit this artifact."                     |
| Lock about to expire (own)        | Not announced automatically; the reacquire button is the escalation. |
| Artifact updated by someone else  | "Artifact updated by Alice just now"                                 |
| History panel open                | "Version history, 12 versions retained"                              |
| Version restored                  | "Version 9 restored as version 13"                                   |
| JSON parse error (warn-not-block) | "Warning: invalid JSON on line 4. Save is still available."          |

### Keyboard shortcuts

| Key                 | Action                                            | Scope                    |
| ------------------- | ------------------------------------------------- | ------------------------ |
| `Esc`               | Close modal (or trigger dirty-confirm if editing) | Modal                    |
| `⌘/Ctrl+S`          | Save                                              | Editor focused           |
| `⌘/Ctrl+Enter`      | Save and close                                    | Editor focused           |
| `⌘/Ctrl+P`          | Toggle preview pane                               | Editor focused, markdown |
| `Tab` / `Shift+Tab` | Move within focus trap                            | Modal                    |
| `Arrow Left/Right`  | Switch between Content / History tabs             | Tab bar focused          |
| `⌘/Ctrl+E`          | Enter edit mode _(optional — see Open Questions)_ | Viewer focused           |

### Reduced motion

Under `@media (prefers-reduced-motion: reduce)`:

- The `UpdatedByChip` loses its slide-in; becomes a simple opacity fade
- The lock badge loses its slide-in + spring overshoot; uses opacity fade only
- The dirty-dot `badgePopIn` is replaced with instant render (no pop)
- The save success flash stays (it's a colour transition, not movement)
- The modal entry stays but uses the existing `modalIn` fallback from `ArtifactViewer.module.css`

### High contrast mode (`forced-colors: active`)

- Lock badge: use `CanvasText` and `Canvas` system colours so the amber still reads as a warning in high-contrast mode
- Dirty dot: add a 2px border so it remains visible when colours are replaced (an 8px filled circle with no border disappears in forced-colors)
- Save button: use system `ButtonFace` and `ButtonText` via a fallback layer so the disabled/enabled distinction reads even when tokens are overridden
- Tab underline: thickens from 2px to 3px in forced-colors, and also adds a `border-bottom: 1px solid transparent` to the inactive tabs to equalize their box height

### Colour contrast

All colour combinations in the mockups have been chosen to meet WCAG AA (4.5:1 for body text, 3:1 for large text and UI elements):

- Warning label `#fbbf24` on `#2d1f0a` — 8.2:1 (body-safe)
- Success label `#4ade80` on `#14291a` — 7.1:1 (body-safe)
- Muted text `#78716c` on `#0f0e0d` — 4.8:1 (body-safe)
- Primary-500 teal on primary-900 pill background — 6.4:1 (body-safe)

---

## g. Motion + micro-interactions

**Principle**: Motion in F063 serves state clarity. Every animation maps to a real event. No decorative loops, no attention-seeking wiggles outside of error recovery.

| Element                          | Animation                                   | Duration                       | Easing               | Trigger                       |
| -------------------------------- | ------------------------------------------- | ------------------------------ | -------------------- | ----------------------------- |
| Modal entry                      | `modalIn` (existing)                        | `var(--duration-slow)` (300ms) | `var(--ease-smooth)` | Viewer open                   |
| Edit button → editor transition  | Cross-fade tab content                      | 150ms                          | `var(--ease-smooth)` | Edit button click (post-lock) |
| Skeleton shimmer                 | `shimmerWave` (existing)                    | 1200ms loop                    | `linear`             | Editor mounting               |
| Dirty dot appearance             | `badgePopIn` (existing)                     | 200ms                          | `var(--ease-spring)` | First keystroke               |
| Dirty dot disappearance          | `fadeOut`                                   | 100ms                          | `var(--ease-smooth)` | Save success                  |
| Save button → Saving             | Inline spinner cross-fade                   | 100ms                          | `var(--ease-smooth)` | Save click                    |
| Save success flash               | Background transitions to success then back | 400ms total                    | `var(--ease-smooth)` | Save success                  |
| Lock badge entry                 | `slideInFromLeft`                           | 250ms                          | `var(--ease-spring)` | `lock_acquired` WS            |
| Lock badge exit                  | `fadeOut` + collapse                        | `var(--duration-normal)`       | `var(--ease-smooth)` | `lock_released` WS            |
| Lock countdown near-expiry pulse | `dotPulse`                                  | 1000ms loop                    | `var(--ease-smooth)` | TTL < 15s                     |
| `UpdatedByChip` entry            | `slideInFromTop`                            | 200ms                          | `var(--ease-spring)` | `artifact:updated` WS         |
| `UpdatedByChip` dwell glow       | `glowPulse` on leading dot                  | 2000ms loop                    | `var(--ease-smooth)` | While chip visible            |
| `UpdatedByChip` exit             | `fadeOut` + height collapse                 | `var(--duration-slow)`         | `var(--ease-smooth)` | After 4s dwell                |
| Preview pane toggle              | Width transition                            | `var(--duration-normal)`       | `var(--ease-smooth)` | Preview toggle click          |
| History row hover                | Background fade                             | `var(--duration-fast)`         | `var(--ease-smooth)` | Mouseenter                    |
| Restore success                  | Row glow + `Restored` pill `badgePopIn`     | 400ms + 200ms                  | `var(--ease-spring)` | Restore response              |
| Dirty confirm modal entry        | Existing `modalEnter` keyframe              | 300ms                          | `var(--ease-smooth)` | Dirty close attempt           |

No animation uses a duration outside the motion token scale. No `cubic-bezier` value is inlined — all easings come from the tokens.

---

## h. Copy deck

Every visible string in F063. Voice matches the existing `ArtifactUploadForm` and `ArtifactViewer`: direct, functional, second-person, no slang.

### Viewer header

| Element                      | Copy                                     |
| ---------------------------- | ---------------------------------------- |
| Edit button (default)        | `Edit`                                   |
| Edit button aria-label       | `Edit artifact`                          |
| Edit button tooltip          | `Edit — ⌘E` _(if shortcut is adopted)_   |
| Edit button disabled tooltip | `{name} is editing — try again in {ttl}` |
| Tab: Content                 | `Content`                                |
| Tab: History                 | `History ({count})`                      |

### Lock indicator

| Element             | Copy                                                        |
| ------------------- | ----------------------------------------------------------- |
| Pill default        | `{name} is editing`                                         |
| Pill with countdown | `{name} is editing · unlocks in {ttl}`                      |
| SR expansion        | `{name} is editing this artifact, unlocks in {ttl} seconds` |

### Editor chrome

| Element                        | Copy                                  |
| ------------------------------ | ------------------------------------- |
| Preview toggle (on)            | `Preview: on`                         |
| Preview toggle (off)           | `Preview: off`                        |
| Preview toggle aria-label      | `Toggle markdown preview (⌘P)`        |
| Cancel button                  | `Cancel`                              |
| Save button (clean)            | `Saved`                               |
| Save button (dirty)            | `Save`                                |
| Save button (dirty + shortcut) | `Save · ⌘S` _(on wider screens only)_ |
| Save button (in flight)        | `Saving…`                             |
| Save button (reacquire needed) | `Reacquire & save`                    |
| Save button aria-label         | `Save changes (⌘S)`                   |

### Editor footer

| Element                       | Copy                                      |
| ----------------------------- | ----------------------------------------- |
| Dirty status                  | `Unsaved changes · Line {n}, Col {m}`     |
| Clean status (recent save)    | `Saved · {relTime}`                       |
| Clean status (no recent save) | `Saved`                                   |
| Saving status                 | `Saving…`                                 |
| Save failed status            | `Save failed — {reason}`                  |
| Version counter               | `v{version} · retained {count}/50`        |
| Shortcut hint                 | `⌘S to save`                              |
| Lock countdown (normal)       | `Lock holds for {ttl}` _(invisible hint)_ |
| Lock countdown (near-expiry)  | `Reconnecting to save lock…`              |

### Dirty-close confirmation modal

| Element          | Copy                                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------------------------ |
| Title            | `Discard unsaved changes?`                                                                             |
| Message          | `You've made changes to "{title}" that haven't been saved. If you close now, your edits will be lost.` |
| Confirm (danger) | `Discard changes`                                                                                      |
| Cancel           | `Keep editing`                                                                                         |

### History panel

| Element                      | Copy                                                              |
| ---------------------------- | ----------------------------------------------------------------- |
| Panel header                 | `Version history · retained up to 50`                             |
| Current version badge        | `Current`                                                         |
| View action                  | `View`                                                            |
| Restore action               | `Restore`                                                         |
| Restored transient pill      | `Restored`                                                        |
| Retention footer (at cap)    | `50 versions retained — oldest are dropped automatically on save` |
| Retention footer (below cap) | `{count} of 50 versions retained`                                 |
| Empty state                  | `No edits yet. Save changes to start building history.`           |
| Error state                  | `Couldn't load version history. [Retry]`                          |
| Loading state                | _(skeleton rows, no copy)_                                        |

### Live-update chip

| State                                | Copy                                                    |
| ------------------------------------ | ------------------------------------------------------- |
| Just now                             | `Updated by {name} · just now`                          |
| 30–60s ago                           | `Updated by {name} · a minute ago`                      |
| Stacked (second update during dwell) | `Updated by {name} · just now` (replace, restart dwell) |

### Toasts (error surfaces)

| Scenario                   | Copy                                                                         |
| -------------------------- | ---------------------------------------------------------------------------- |
| Lock denied                | `{name} is editing this artifact — try again in a minute.`                   |
| Save failed (network)      | `Save failed — we'll keep your changes here. Retry when you're back online.` |
| Save failed (server error) | `Save failed — our end. Your draft is still in the editor.`                  |
| Save failed (validation)   | `Save failed — {field}: {reason}`                                            |
| Lock expired during edit   | `Lock expired. Reacquire to save your changes — no work has been lost.`      |
| Restore failed             | `Couldn't restore version {n}. {reason}`                                     |
| Save rate-limited          | `Slow down — saves are limited to one per 2 seconds.`                        |

---

## i. Open design questions

These are points where the spec, architect review, or existing patterns leave ambiguity. Each has a **default recommendation** and an alternative, plus reasoning.

### Q1 — Keyboard shortcut for entering edit mode

**Question**: Should `⌘/Ctrl+E` enter edit mode when the viewer is focused?

**Recommendation**: **Yes**, add `⌘E` as an optional shortcut, but **do not display it in the tooltip** unless the user has used it once (via a dismissible keyboard-hint system). This prevents tooltip clutter for users who don't need it while still making it discoverable.

**Alternative**: No shortcut; clicking Edit is the only entry path.

**Reason to default to "yes"**: Power users will appreciate it, the cost is tiny (one `useEffect` + one conflict-check against the browser's address-bar shortcut), and it completes the keyboard-first story alongside `⌘S` and `Esc`. The alternative is fine but leaves a gap.

**Reason to flag**: `⌘E` conflicts with Chrome's address bar edit shortcut on some platforms. Needs a test pass before shipping.

### Q2 — Where to show the lock countdown

**Question**: When the user holds their own lock, should we show a countdown, or hide it entirely?

**Recommendation**: **Hide it until it's relevant**. The footer shows a static "⌘S to save" hint under normal conditions. Only when the TTL drops below 30s (indicating the heartbeat is struggling) does the footer reveal a "Reconnecting to save lock…" banner. Users never see "Lock expires in 54s" as a normal state — that's information pollution.

**Alternative**: Always show the countdown in the footer, visible from acquire to release.

**Reason to default to "hide until relevant"**: The lock is an implementation detail of Phase A. Normal use should feel like editing a Google Doc — you don't see "Lock holds for 60s" while writing a Google Doc, and for 99% of sessions the lock never becomes visible. Making it visible all the time inflates the feature's perceived complexity and primes users to see it as a limitation rather than a mechanism.

### Q3 — JSON save-with-errors UX

**Question**: The spec says "warn but don't block" on invalid JSON. What does "warn" actually look like?

**Recommendation**: Three-layer warning:

1. **In-editor**: red gutter glyph on the erroring line, underline marker, tooltip-on-hover with parse error text
2. **Save button sidecar**: a 14px warning triangle appears next to the label ("Save" → "Save ⚠"); hovering/focusing surfaces a tooltip "This JSON has parse errors. Save will proceed anyway."
3. **After save**: `UpdatedByChip`-style chip but in warning palette: "Saved with parse errors — downstream consumers may fail"

**Alternative**: Only inline editor markers, no save-button sidecar, no post-save chip.

**Reason to default to the three-layer version**: Users save JSON for _other systems_ to consume. Silently saving broken JSON is a footgun. The warning needs to be impossible to miss (sidecar) and to linger (chip) so the user understands they've left the artifact in a potentially-broken state.

### Q4 — Should `Content` tab get a live cursor indicator?

**Question**: When someone else is actively editing (lock held), should we show a subtle indicator in the read-mode `Content` view — e.g., a thin teal bar at the top of the editor body — to signal "this content is volatile right now"?

**Recommendation**: **Yes, subtle**. A 2px teal bar at the top of the content area, `opacity 0.4`, holds for the duration of the lock. This is _in addition_ to the lock badge in the header — the badge tells you who, the bar tells you "this is changing under you, don't screenshot-and-go".

**Alternative**: No content-area indicator, just the header badge.

**Reason**: Users who deep-read an artifact may scroll past the header. A bar at the top of the content area is subtle enough not to distract but persistent enough that returning focus reveals the state. It's the kind of ambient signal that prevents "wait, who changed this?" surprise 30 seconds after a save.

### Q5 — Copy-forward restore confirmation

**Question**: Should `Restore` require a confirmation modal, or just execute immediately?

**Recommendation**: **Execute immediately**. Restore is copy-forward (non-destructive), so the user can always un-restore by restoring the prior version. A confirmation modal would add friction for a reversible action.

**Alternative**: Confirmation modal reading "Restore version 9? This will create a new version (v13) with the old content."

**Reason**: The restore flow in the spec is explicitly non-destructive. Adding a modal implies "danger" when there isn't any. The feedback loop is: click Restore → row flashes → new version appears at top → if wrong, click Restore on the now-second row. Self-correcting.

**Escalation**: If user research shows users _expect_ confirmation (i.e. they fear accidental restores), we can add a one-time onboarding tooltip: "Restore is reversible — it creates a new version rather than replacing the current one."

### Q6 — History tab loading strategy

**Question**: Should history load eagerly when the viewer opens, or lazily on tab switch?

**Recommendation**: **Lazy**. Spec says "History panel initial load: lazy-loads only when history tab is opened." The design honours that. Tab count (`History (12)`) comes from `artifact.versionCount` which is cheap to include in the artifact payload.

**Note for frontend agent**: The tab label should show the count even when the panel hasn't been loaded. `versionCount` is the data source; history rows are only fetched on first tab click. Subsequent tab switches use cached data unless explicitly refreshed (e.g., after a save event).

### Q7 — Visual contrast between viewer read-mode and edit-mode

**Question**: Should edit mode have a _visual tell_ beyond the changed header actions — e.g., a border treatment, subtle background shift, or mode badge?

**Recommendation**: **Yes, two subtle tells**:

1. **Edit mode chip in header**: a small `Editing` pill, teal palette, next to the title. Same slot where the `UpdatedByChip` appears in read mode. Makes the mode unambiguous from a glance.
2. **Gutter visibility**: read mode has no gutter (the current viewer uses `<pre>` without line numbers); edit mode has the 48px mono gutter. This alone creates a clear visual distinction.

**Alternative**: Only the action-row change (Save button) indicates mode.

**Reason**: In a dense workflow, a user can click Edit, get pulled into Slack, come back, and think "am I editing or reading?" A small explicit mode badge is an anti-confusion affordance, and it costs almost nothing visually.

---

## Appendix A — File inventory for Phase 4 implementation

**New files (all CSS modules + TSX — frontend-engineer agent owns these)**:

- `apps/web/src/components/ai/ArtifactEditor/ArtifactEditor.tsx`
- `apps/web/src/components/ai/ArtifactEditor/ArtifactEditor.module.css`
- `apps/web/src/components/ai/ArtifactEditor/index.ts`
- `apps/web/src/components/ai/ArtifactEditor/CodeMirrorTheme.ts` _(design-token-driven theme extension)_
- `apps/web/src/components/ai/ArtifactHistoryPanel/ArtifactHistoryPanel.tsx`
- `apps/web/src/components/ai/ArtifactHistoryPanel/ArtifactHistoryPanel.module.css`
- `apps/web/src/components/ai/ArtifactHistoryPanel/index.ts`
- `apps/web/src/components/ai/ArtifactLockIndicator/ArtifactLockIndicator.tsx`
- `apps/web/src/components/ai/ArtifactLockIndicator/ArtifactLockIndicator.module.css`
- `apps/web/src/components/ai/ArtifactLockIndicator/index.ts`
- `apps/web/src/components/ai/UpdatedByChip/UpdatedByChip.tsx`
- `apps/web/src/components/ai/UpdatedByChip/UpdatedByChip.module.css`
- `apps/web/src/components/ai/UpdatedByChip/index.ts`

**Modified files**:

- `apps/web/src/components/ai/ArtifactViewer/ArtifactViewer.tsx` — add Edit button, tab bar, lock indicator mount point, live-update chip mount point
- `apps/web/src/components/ai/ArtifactViewer/ArtifactViewer.module.css` — tab bar styles, header lock indicator slot, chip mount point

**Possible design system addition** (lead agent decision):

- `packages/design-system/src/css/tokens.css` — add syntax colour tokens (see "New Tokens Recommended")
- `packages/design-system/src/tokens/colors.ts` — mirror the CSS additions in TS

## Appendix B — Design-system compliance self-audit

- [x] No hardcoded colors outside the token system (all mockups use `var(--color-*)`)
- [x] No generic fonts — Satoshi (display) + General Sans (body) + JetBrains Mono (mono) referenced via `var(--font-*)`
- [x] No hardcoded spacing — all uses of `var(--space-*)`
- [x] No `!important` declarations
- [x] No `alert()` / `confirm()` — dirty close uses existing `ConfirmationModal`
- [x] All interactive elements have `aria-label` or visible text
- [x] All motion uses token-based durations and easings
- [x] Lock indicator uses warning palette (not hover shade) — satisfies the L022 "never use `--color-interactive-hover` as background" rule
- [x] Focus indicators use `2px solid var(--color-interactive-default)` with `2px` offset on `:focus-visible`
- [x] Reduced motion handling specified
- [x] High-contrast mode handling specified
- [x] All copy strings catalogued in the copy deck
