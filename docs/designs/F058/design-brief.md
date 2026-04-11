# Design Brief: F058 — Artifact References in Messages

## Purpose

Users attach artifact references to chat messages. Preview cards show inline in messages. A popover picker in the composer lets users search and select artifacts. Selected artifacts appear as removable chips above the input. This creates a persistent, discoverable link between conversations and structured content.

## Components

### 1. ArtifactRefPreview

Compact card shown in messages below text content, after file attachments, before reactions. Clickable — opens ArtifactViewer.

#### Visual Direction

Borrows the established ArtifactBrowser card pattern but is narrower and more compact for inline context. Distinguished from file attachments via a subtle teal left-border accent. Uses the same type-tag color system (HTML=teal, Markdown=blue, JSON=green, Text=neutral, Image=amber).

#### Layout

- **Container**: `flex-direction: column`, `gap: --space-1`, `max-width: 420px`, `margin-top: --space-2`
- **Card**: Column layout with 3 rows: header (type tag + title), summary (1-line clamp), footer (author + time)
- **Cards stack vertically** with `gap: --space-1-5` between them

#### Token Specification

- **Background**: `--color-bg-surface` (default), `--color-bg-tertiary` (hover)
- **Border**: `1px solid --color-border-subtle`, left border `2px solid rgba(--color-primary-500-rgb, 0.35)`
- **Border hover**: `--color-primary-700`, left border `--color-primary-500`
- **Shadow hover**: `0 2px 8px rgba(0, 0, 0, 0.2)`
- **Border radius**: `--radius-default`
- **Padding**: `--space-3` all sides
- **Title**: `--font-display`, `--text-sm`, `--font-semibold`, `--color-text-primary`
- **Type tag**: `--font-mono`, `10px`, `--font-semibold`, uppercase, per-type colors (see below)
- **Summary**: `--font-body`, `--text-xs`, `--color-text-secondary`, 1-line clamp
- **Footer**: `--font-body`, `--text-xs`, `--color-text-muted`
- **Transition**: `all --duration-fast --ease-smooth`

#### Type Tag Colors

| Type     | Text Color               | Background            |
| -------- | ------------------------ | --------------------- |
| HTML     | `--color-primary-400`    | `--color-primary-900` |
| Markdown | `--color-info-400`       | `--color-info-900`    |
| JSON     | `--color-success-400`    | `--color-success-900` |
| Text     | `--color-text-secondary` | `--color-bg-subtle`   |
| Image    | `--color-warning-400`    | `--color-warning-900` |

These match the ArtifactBrowser `.typeTag` pattern but extend it with per-type color differentiation for visual scannability.

#### Interaction States

- **Default**: Surface background, subtle border, teal left accent at 35% opacity
- **Hover**: Tertiary background, primary-700 border, solid teal left accent, shadow, open-arrow icon fades in
- **Active/Pressed**: Slightly darker background (via browser default)
- **Focus**: `outline: 2px solid --color-interactive-default`, `offset: 2px`
- **Deleted**: Dashed border, 0.6 opacity, non-clickable, italic "Artifact deleted" title in muted color, document-minus icon replaces type tag

#### Accessibility Spec

- **Element**: `<button>` (clickable to open viewer)
- **ARIA**: `role="listitem"` inside a `role="list"` container with `aria-label="Referenced artifacts"`
- **Labels**: `aria-label="Open artifact: {title}"` on each card
- **Keyboard**: Enter/Space opens ArtifactViewer, Tab navigates between cards
- **Deleted state**: No `<button>`, uses `<div>` since non-interactive. Still present in list for context.
- **Screen reader**: Deleted card announces "Artifact deleted, this artifact is no longer available"

#### Edge Cases

- **Long title**: Truncates with ellipsis (single line, `white-space: nowrap`)
- **No summary**: Card renders without summary row — header + footer only (still looks balanced)
- **Long summary**: Clamped to 1 line with `-webkit-line-clamp: 1`
- **Many cards**: Stack vertically, no limit (scrolls with message content)

---

### 2. ArtifactPicker

Popover that opens from an artifact attach button in the composer. Contains search, type filter pills, scrollable item list with multi-selection.

#### Visual Direction

Follows the existing ArtifactBrowser panel aesthetic — same search bar, filter pills, and card patterns. But contained in a floating popover with shadow and border, positioned above the composer. Checkbox-style selection indicators.

#### Layout

- **Popover**: Absolute positioned, `width: 360px`, `max-height: 420px`, opens above the trigger button
- **Sections** (top to bottom): Header (title + close), Search bar, Filter pills, Scrollable list, Footer (count + done)
- **Z-index**: `--z-popover` (1300)

#### Token Specification

- **Background**: `--color-bg-elevated`
- **Border**: `1px solid --color-border-default`
- **Border radius**: `--radius-lg`
- **Shadow**: `--shadow-xl`
- **Header padding**: `--space-3 --space-4`
- **Title**: `--font-display`, `--text-sm`, `--font-semibold`
- **Search input**: `--font-body`, `--text-xs`, transparent bg, `--color-text-primary`
- **Filter pills**: Match ArtifactBrowser `.pill` / `.pillActive` exactly
- **List items**: `--space-2 --space-3` padding, `--radius-default` border-radius
- **Item title**: `--font-display`, `--text-sm`, `--font-medium`
- **Item meta**: `--font-body`, `--text-xs`, `--color-text-muted`
- **Entry animation**: `pickerEnter` — translateY(8px) + scale(0.96) to origin, `--duration-slow`, `--ease-spring`
- **Scrollbar**: Match ArtifactBrowser custom scrollbar (8px, neutral-700 thumb)

#### Interaction States

- **Item default**: Transparent background
- **Item hover**: `--color-bg-tertiary` background
- **Item selected**: `--color-primary-950` background, `--color-primary-700` border, checkmark icon filled with `--color-interactive-default`
- **Item focus**: `outline: 2px solid --color-interactive-default`, `offset: -2px`
- **Filter pill active**: `--color-primary-400` text, `--color-primary-900` bg, `--color-primary-700` border (matches ArtifactBrowser)
- **Empty state — search miss**: Document icon at 0.3 opacity, "No artifacts found", "Try a different search term or filter"
- **Empty state — no artifacts**: "No artifacts yet", "Artifacts created in this channel will appear here"

#### Accessibility Spec

- **Element**: `role="dialog"` with `aria-label="Select artifacts to attach"`
- **Not a modal**: `aria-modal="false"` — user can still interact with the composer behind it
- **Trigger button**: `aria-expanded="true/false"`, `aria-controls="artifact-picker"`
- **List**: `role="listbox"` with `aria-multiselectable="true"`
- **Items**: `role="option"` with `aria-selected="true/false"`
- **Filter pills**: `aria-pressed="true/false"` toggle buttons
- **Keyboard**: Escape closes popover (returns focus to trigger), Arrow keys navigate list items, Space/Enter toggles selection, Tab moves through search/filters/list/done
- **Focus management**: On open, focus moves to search input. On close, focus returns to trigger button.
- **Search**: Debounced (300ms) — same pattern as ArtifactBrowser

#### Edge Cases

- **Many items**: Scrollable list, 8px custom scrollbar
- **Long item title**: Truncates with ellipsis
- **Many selected**: Footer count updates, chips accumulate above composer
- **No results after typing**: Instant transition to empty state
- **Popover positioning**: Opens upward from button; if near viewport top, could need repositioning (implementation concern)

---

### 3. Staged Artifact Chips

Removable chips shown above the composer input when artifacts are selected. Similar to FileUploader staged files but as compact pills.

#### Visual Direction

Compact pill form factor with type badge (color-coded), truncated title, and a close/remove button. Sits in a wrapping flex row above the input container. Visual weight is lighter than staged files (no thumbnail, smaller form factor).

#### Layout

- **Container**: `display: flex`, `flex-wrap: wrap`, `gap: --space-1-5`, `padding-bottom: --space-2`
- **Chip**: Inline-flex, `max-width: 240px`, `padding: --space-1` (right side), `--space-2` (left side)
- **Contents**: Type badge + title text + remove button

#### Token Specification

- **Background**: `--color-bg-surface`
- **Border**: `1px solid --color-border-subtle`, `--color-border-default` on hover
- **Border radius**: `--radius-default`
- **Type badge**: `--font-mono`, `9px`, same per-type colors as ArtifactRefPreview
- **Title**: `--font-body`, `--text-xs`, `--font-medium`, `--color-text-primary`
- **Remove button**: 20x20, transparent bg, `--color-text-muted`
- **Remove hover**: `--color-error-900` bg, `--color-error-400` text
- **Entry animation**: `chipEnter` — scale(0.9) to 1, `--duration-normal`, `--ease-spring`

#### Interaction States

- **Default**: Subtle border, surface background
- **Hover**: Border becomes more visible (`--color-border-default`)
- **Remove hover**: Red tint on close button (error-900 bg, error-400 icon)
- **Remove focus**: `outline: 2px solid --color-interactive-default`, `offset: 1px`

#### Accessibility Spec

- **Container**: `role="list"` with `aria-label="Attached artifacts"`
- **Chips**: `role="listitem"`
- **Remove button**: `<button>` with `aria-label="Remove {artifact title}"`
- **Keyboard**: Tab to chip area, Tab to individual remove buttons, Enter/Space activates remove
- **Screen reader**: Chip announces as "{type} {title}, remove button"

#### Edge Cases

- **Long title**: Truncates at `max-width: 240px` with ellipsis
- **Many chips**: Wraps to multiple lines (flex-wrap)
- **Single chip**: Renders normally, no special case
- **All removed**: Staged area disappears entirely (conditional render)

---

## Composer Integration

The artifact attach button sits next to the existing file attach button in the `button-group`. It uses a document-plus icon (distinct from the paperclip file icon).

### Button States

- **Default**: `--color-text-muted`, transparent background (matches `.attachButton` in MessageComposer)
- **Hover**: `--color-text-primary`, `--color-bg-subtle` background
- **Active (picker open)**: `--color-primary-400`, `--color-primary-900` background — teal tint indicates the picker is active
- **Focus**: Standard `outline: 2px solid --color-interactive-default`, `offset: 2px`

### Visual Hierarchy in Messages

Content renders in this order within a message body:

1. Message text (`.content`)
2. File attachments (existing `AttachmentPreview`)
3. **Artifact reference cards** (new `ArtifactRefPreview`)
4. Reactions (existing reaction chips)

Artifact cards use `margin-top: --space-2` to separate from content above, matching the file attachment container margin.

---

## Reduced Motion

All animations degrade gracefully:

- Picker entry animation: removed
- Chip entry animation: removed
- Hover transitions: removed
- Card hover transitions: removed

Tested via `@media (prefers-reduced-motion: reduce)`.

---

## Implementation Notes for Frontend Engineer

1. **Reuse ArtifactBrowser patterns**: The type tag colors, card structure, search/filter UX, and scrollbar styles are directly lifted from `ArtifactBrowser.module.css`. Use the same CSS token patterns.

2. **Left border accent**: The teal left-border on preview cards is the key visual differentiator from file attachment cards. Use `border-left: 2px solid rgba(var(--color-primary-500-rgb), 0.35)`.

3. **Checkbox selection**: The picker uses a checkbox-style indicator (rounded square with checkmark) rather than the highlight-only selection in ArtifactBrowser. This gives clearer multi-select affordance.

4. **Popover positioning**: Use the same positioning pattern as the emoji picker in MessageComposer — absolute positioning above the trigger, with `bottom: calc(100% + --space-2)`.

5. **Staged chips above input**: The chips container sits _outside_ the `inputContainer` div but _inside_ the composer wrapper, above it. When no artifacts are staged, the container is not rendered.

6. **Deleted artifacts**: Use a `<div>` instead of `<button>` for deleted cards since they are not interactive. Apply `.deleted` class for dashed border + opacity treatment.
