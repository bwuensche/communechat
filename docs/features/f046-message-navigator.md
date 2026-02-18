# Feature: Message Navigator

**ID**: F046 | **Status**: Done | **Priority**: P2 | **Size**: M

## What

A keyboard-native inline message navigator that lets users quickly browse and jump to messages within a channel. Triggered by pressing Up arrow in an empty chat input, the composer transforms into a search/navigation mode where users can scroll through their own messages, search by content, or filter by author (`@username`) and channel (`#channel`). Selecting a message jumps to it in the scrollback. On mobile/tablet, a dedicated button provides the same experience.

## Why

- **Power-user efficiency**: Keyboard-driven navigation without reaching for a mouse or opening a modal
- **Quick recall**: "What did I say earlier?" is a constant need - Up arrow is the most natural gesture (borrowed from terminal/IRC history)
- **Contextual search**: Lighter and faster than F010 (full search modal) for quick lookups within a channel
- **Cross-user browsing**: `@bloom` filter lets you quickly scan what someone said, ideal for catching up on conversations
- **Complements F010**: F010 is server-wide deep search with filters, date ranges, has:file. F046 is quick inline channel navigation. Both serve distinct needs.

## Acceptance Criteria

- [x] Pressing Up arrow in an empty chat input activates navigator mode
- [x] Navigator shows the current user's own messages in the current channel by default (newest first)
- [x] Typing text filters messages by content (client-side for loaded messages, API for deeper search)
- [x] Typing `@username` filters messages by that author
- [x] Typing `#channel` expands scope to a different channel
- [x] Active filters display as removable pill chips
- [x] Arrow Up/Down navigates through results, with visual selection indicator
- [x] Enter or click on a result jumps to that message in the channel (scroll + highlight)
- [x] Escape dismisses the navigator and returns to normal chat input
- [x] Mobile/tablet: dedicated navigator button visible in the composer toolbar
- [x] Touch targets on result items meet 44px minimum height
- [x] Navigator panel has a max height of ~40vh and scrolls internally
- [x] Loading state shown while fetching results
- [x] Empty state shown when no messages match
- [x] Keyboard shortcut hint shown to first-time users

## Design Specification

### Design Direction

The navigator is an **extension of the chat input**, not a separate modal. It follows the existing autocomplete pattern (EmojiAutocomplete, MentionAutocomplete) but is larger and more capable. The aesthetic is "command palette meets terminal history" - lightweight, fast, and keyboard-native.

**Key principle**: The chat input itself transforms into the navigator search field. No separate search input. The input placeholder, border color, and surrounding UI change to indicate navigator mode.

### Color & Visual Language

All values reference Commune design system tokens:

| Element              | Token                                      | Purpose                                |
| -------------------- | ------------------------------------------ | -------------------------------------- |
| Navigator panel bg   | `var(--color-bg-overlay)`                  | Matches autocomplete popups            |
| Panel backdrop       | `backdrop-filter: blur(12px)`              | Depth, matches existing popups         |
| Panel border         | `var(--color-border-default)`              | Consistent with autocompletes          |
| Panel shadow         | `var(--shadow-lg)`                         | Elevation, matches autocompletes       |
| Active mode border   | `var(--color-primary-500)`                 | Teal accent signals navigator mode     |
| Selected item bg     | `var(--color-bg-subtle)`                   | Matches autocomplete selection         |
| Selected item accent | `2px solid var(--color-primary-500)`       | Left border on selected item           |
| Filter pill bg       | `rgba(var(--color-primary-500-rgb), 0.15)` | Matches existing filterToggleActive    |
| Filter pill border   | `var(--color-primary-500)`                 | Teal border for active filters         |
| Filter pill text     | `var(--color-primary-400)`                 | Readable teal on dark bg               |
| Search highlight     | `rgba(var(--color-primary-500-rgb), 0.25)` | Matches SearchResultItem mark style    |
| Timestamp            | `var(--color-text-muted)`                  | De-emphasized metadata                 |
| Channel badge bg     | `var(--color-bg-tertiary)`                 | Matches SearchResultItem channel style |

### Typography

| Element           | Font                  | Size               | Weight                 |
| ----------------- | --------------------- | ------------------ | ---------------------- |
| Message content   | `var(--font-body)`    | `var(--text-sm)`   | `var(--font-regular)`  |
| Author name       | `var(--font-display)` | `var(--text-sm)`   | `var(--font-semibold)` |
| Timestamp         | `var(--font-mono)`    | `var(--text-xs)`   | `var(--font-regular)`  |
| Filter pill label | `var(--font-body)`    | `var(--text-xs)`   | `var(--font-medium)`   |
| Section header    | `var(--font-body)`    | `var(--text-xs)`   | `var(--font-semibold)` |
| Empty state title | `var(--font-display)` | `var(--text-base)` | `var(--font-semibold)` |
| Empty state body  | `var(--font-body)`    | `var(--text-sm)`   | `var(--font-regular)`  |
| Input placeholder | `var(--font-body)`    | `var(--text-base)` | `var(--font-regular)`  |
| Keyboard hint     | `var(--font-mono)`    | `var(--text-xs)`   | `var(--font-regular)`  |

### Layout & Spacing

```
Navigator panel:
  position: absolute
  bottom: calc(100% + var(--space-1))   // Same offset as autocompletes
  left: 0
  right: 0                              // Full width of composer
  max-height: 40vh
  z-index: var(--z-popover)
  border-radius: var(--radius-lg)
  overflow: hidden

Result item:
  padding: var(--space-3) var(--space-4)
  gap: var(--space-3)                    // Between avatar and content
  min-height: 52px                       // Touch-friendly (>44px)
  border-left: 2px solid transparent     // Selection accent placeholder

Avatar:
  width: 28px
  height: 28px
  border-radius: var(--radius-full)
  flex-shrink: 0

Filter bar (when filters active):
  padding: var(--space-2) var(--space-3)
  gap: var(--space-2)
  border-bottom: 1px solid var(--color-border-subtle)

Filter pill:
  padding: var(--space-1) var(--space-2)
  border-radius: var(--radius-full)
  gap: var(--space-1)
```

### States & ASCII Mockups

#### State 1: Idle (Normal Chat Input)

Standard chat input, no navigator visible. The only change is a subtle up-arrow hint icon on the right side of the input when it is empty and focused (desktop only).

```
┌─────────────────────────────────────────────────────────┐
│                    Message List                         │
│                                                         │
│  [avatar] alice  2:30 PM                               │
│  Hey, has anyone looked at the new API docs?            │
│                                                         │
│  [avatar] bloom  2:32 PM                               │
│  Yeah, the auth flow changed. Check /api/v2/auth       │
│                                                         │
│  [avatar] you  2:35 PM                                 │
│  Thanks! I'll take a look                              │
│                                                         │
├─────────────────────────────────────────────────────────┤
│ ┌─────────────────────────────────────────────────────┐ │
│ │ Message #general...                          [↑] 📎😀│ │
│ └─────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────┘

[↑] = subtle hint icon, only visible when input is empty + focused (desktop)
      on mobile, this is a tappable button
```

#### State 2: Navigator Active - Default (Own Messages)

User pressed Up arrow (or tapped navigator button). Input border turns teal, placeholder changes, navigator panel slides up.

```
┌─────────────────────────────────────────────────────────┐
│                    Message List                         │
│                                                         │
│                                                         │
│  ┌───────────────────────────────────────────────────┐  │
│  │ YOUR RECENT MESSAGES              ↑↓ navigate  ⏎ go│  │
│  │─────────────────────────────────────────────────  │  │
│  │▌ [av] you · 2 min ago                            │  │
│  │  Thanks! I'll take a look                        │  │
│  │──────────────────────────────────────────────────│  │
│  │  [av] you · 15 min ago                           │  │
│  │  Can someone review PR #42?                      │  │
│  │──────────────────────────────────────────────────│  │
│  │  [av] you · 1 hr ago                             │  │
│  │  The deployment script needs updating, I'll...   │  │
│  │──────────────────────────────────────────────────│  │
│  │  [av] you · 3 hr ago                             │  │
│  │  Good morning everyone! Ready for the sprint     │  │
│  └───────────────────────────────────────────────────┘  │
├─────────────────────────────────────────────────────────┤
│ ┌─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┐ │
│ │ Search messages... (↑↓ navigate, esc close)  📎 😀│ │
│ └─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┘ │
└─────────────────────────────────────────────────────────┘

▌ = teal left-border accent on selected item
─ ─ = teal border on input (navigator mode indicator)
```

#### State 3: Navigator Active - Searching

User typed a search term. Results update to show matching messages from own history.

```
  ┌───────────────────────────────────────────────────┐
  │ YOUR MESSAGES MATCHING "api docs"    ↑↓ navigate  │
  │─────────────────────────────────────────────────  │
  │▌ [av] you · 15 min ago                           │
  │  Has anyone looked at the new «api docs»?        │
  │──────────────────────────────────────────────────│
  │  [av] you · 2 days ago                           │
  │  I updated the «api docs» for the chat service   │
  │──────────────────────────────────────────────────│
  │  [av] you · 1 week ago                           │
  │  The old «api docs» are in /docs/v1              │
  └───────────────────────────────────────────────────┘
┌─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┐
│ api docs                                        📎 😀│
└─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┘

«api docs» = highlighted search match (teal bg)
```

#### State 4: Navigator Active - @user Filter

User typed `@bloom`. Navigator switches to showing Bloom's messages. The @bloom becomes a filter pill.

```
  ┌───────────────────────────────────────────────────┐
  │ ┌──────────┐                                      │
  │ │ @bloom ✕ │  in #general                         │
  │ └──────────┘                                      │
  │─────────────────────────────────────────────────  │
  │▌ [av] bloom · 3 min ago                          │
  │  Yeah, the auth flow changed. Check /api/v2/auth │
  │──────────────────────────────────────────────────│
  │  [av] bloom · 30 min ago                         │
  │  I pushed a fix for the rate limiter, can someone│
  │──────────────────────────────────────────────────│
  │  [av] bloom · 2 hr ago                           │
  │  The CI pipeline is green now, we should deploy  │
  └───────────────────────────────────────────────────┘
┌─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┐
│ Search bloom's messages...                      📎 😀│
└─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┘

Filter pill: teal bg (15% opacity), teal border, ✕ to remove
After @bloom resolves to a filter, input clears for further search terms
```

#### State 5: Navigator Active - #channel Scope

User typed `#backend` to search in a different channel. Channel becomes a filter pill.

```
  ┌───────────────────────────────────────────────────┐
  │ ┌──────────┐ ┌────────────┐                       │
  │ │ @bloom ✕ │ │ #backend ✕ │                       │
  │ └──────────┘ └────────────┘                       │
  │─────────────────────────────────────────────────  │
  │▌ [av] bloom · 1 hr ago               #backend   │
  │  The migration script has a bug on line 42       │
  │──────────────────────────────────────────────────│
  │  [av] bloom · yesterday               #backend   │
  │  I'm refactoring the auth middleware today       │
  └───────────────────────────────────────────────────┘
┌─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┐
│ Search bloom's messages in #backend...          📎 😀│
└─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┘

Channel badge visible on results when scope ≠ current channel
Multiple filter pills can be combined
```

#### State 6: Navigator Active - No Results

```
  ┌───────────────────────────────────────────────────┐
  │ ┌──────────┐                                      │
  │ │ @bloom ✕ │  in #general                         │
  │ └──────────┘                                      │
  │─────────────────────────────────────────────────  │
  │                                                   │
  │              No messages found                    │
  │                                                   │
  │    No messages from bloom matching "xyzabc"       │
  │    in #general. Try a different search or         │
  │    remove filters.                                │
  │                                                   │
  └───────────────────────────────────────────────────┘
┌─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┐
│ xyzabc                                          📎 😀│
└─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┘
```

#### State 7: Navigator Active - Loading

```
  ┌───────────────────────────────────────────────────┐
  │ SEARCHING...                                      │
  │─────────────────────────────────────────────────  │
  │                                                   │
  │                  ● ● ●                            │
  │              Searching messages...                │
  │                                                   │
  └───────────────────────────────────────────────────┘
┌─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┐
│ deployment script                               📎 😀│
└─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┘

● ● ● = animated dots (same as SearchModal loader)
Loading shown after 300ms debounce on typing
```

#### State 8: Mobile Layout

On mobile, the navigator button replaces the subtle ↑ hint with a visible, tappable icon in the input toolbar.

```
┌──────────────────────────────┐
│        Message List          │
│                              │
│ ┌──────────────────────────┐ │
│ │ ┌────────┐               │ │
│ │ │@bloom ✕│ in #general   │ │
│ │ └────────┘               │ │
│ │──────────────────────────│ │
│ │▌ bloom · 3 min ago      │ │
│ │  Yeah, the auth flow    │ │
│ │  changed. Check /api/...│ │
│ │──────────────────────────│ │
│ │  bloom · 30 min ago     │ │
│ │  I pushed a fix for the │ │
│ │  rate limiter, can...   │ │
│ │──────────────────────────│ │
│ │  bloom · 2 hr ago       │ │
│ │  The CI pipeline is     │ │
│ │  green now, we should...│ │
│ └──────────────────────────┘ │
├──────────────────────────────┤
│┌────────────────────────────┐│
││Search bloom's msgs... [⏎]📎││
│└────────────────────────────┘│
└──────────────────────────────┘

Mobile differences:
- Navigator panel takes more vertical space (~50vh)
- Avatars hidden to save horizontal space
- Result items have larger touch targets (56px min-height)
- Send button shows ⏎ icon for "jump to message"
- Dismiss via back gesture, X button, or tap outside
```

**Mobile navigator trigger (when input is idle):**

```
├──────────────────────────────┤
│┌────────────────────────────┐│
││Message #general...   [⌚]📎😀││
│└────────────────────────────┘│
└──────────────────────────────┘

[⌚] = clock/history icon button, always visible on mobile
      same position as the [↑] hint on desktop
      44px touch target
```

### Interaction Patterns

#### Keyboard Shortcuts (Desktop)

| Key         | Context                                     | Action                                    |
| ----------- | ------------------------------------------- | ----------------------------------------- |
| `↑`         | Empty input, navigator closed               | Open navigator (own messages)             |
| `↑`         | Navigator open                              | Select previous result                    |
| `↓`         | Navigator open                              | Select next result                        |
| `Enter`     | Navigator open, item selected               | Jump to selected message                  |
| `Escape`    | Navigator open                              | Close navigator, return to chat input     |
| `Backspace` | Navigator open, input empty, filters active | Remove last filter pill                   |
| Any text    | Navigator open                              | Search/filter messages                    |
| `@`         | Navigator open                              | Begin author filter (shows autocomplete)  |
| `#`         | Navigator open                              | Begin channel filter (shows autocomplete) |

#### Filter Resolution Flow

When user types `@` in navigator mode:

1. Show inline autocomplete of server members (reuse MentionAutocomplete data)
2. User selects a member → `@bloom` resolves into a filter pill
3. Input clears, placeholder updates to "Search bloom's messages..."
4. Results switch to that user's messages
5. User can continue typing to search within that user's messages

When user types `#`:

1. Show inline autocomplete of accessible channels
2. User selects a channel → `#backend` resolves into a filter pill
3. Scope changes, results reload for the new channel
4. Channel badge appears on results if scope ≠ current channel

#### Touch Interactions (Mobile/Tablet)

| Gesture                           | Action                                  |
| --------------------------------- | --------------------------------------- |
| Tap navigator button (clock icon) | Open navigator                          |
| Tap result item                   | Jump to message                         |
| Tap filter pill ✕                 | Remove that filter                      |
| Swipe result left                 | Dismiss result (optional, stretch goal) |
| Tap outside panel                 | Close navigator                         |
| Back gesture                      | Close navigator                         |

#### Jump-to-Message Behavior

When a message is selected (Enter or tap):

1. Navigator closes
2. Channel scrolls to the target message
3. Message receives a brief highlight animation:
   - Background flashes `rgba(var(--color-primary-500-rgb), 0.15)`
   - Fades out over `var(--duration-slower)` (500ms)
   - Same animation used by F010 search "jump to message"
4. If the message is not in the currently loaded scroll buffer, fetch the surrounding messages first

### Animations

| Animation                | Duration                         | Easing               | Details                                             |
| ------------------------ | -------------------------------- | -------------------- | --------------------------------------------------- |
| Panel slide up           | `var(--duration-fast)` (100ms)   | `var(--ease-smooth)` | `translateY(8px)` → `translateY(0)`, opacity 0 → 1  |
| Panel dismiss            | `var(--duration-fast)` (100ms)   | `var(--ease-smooth)` | Reverse of slide up                                 |
| Input border mode change | `var(--duration-fast)` (100ms)   | `var(--ease-smooth)` | Border color transition to teal                     |
| Result item stagger      | `var(--duration-normal)` (200ms) | `var(--ease-smooth)` | 30ms delay between items, `translateY(4px)` fade in |
| Selected item transition | `var(--duration-fast)` (100ms)   | `var(--ease-smooth)` | Background and left-border color transition         |
| Filter pill appear       | `var(--duration-fast)` (100ms)   | `var(--ease-spring)` | Scale 0.8 → 1.0 with slight overshoot               |
| Filter pill remove       | `var(--duration-fast)` (100ms)   | `var(--ease-smooth)` | Scale 1.0 → 0.8, opacity fade out                   |
| Jump highlight           | `var(--duration-slower)` (500ms) | `var(--ease-smooth)` | Teal bg flash, fades to transparent                 |
| Loading dots             | 1200ms per cycle                 | ease-in-out          | Same as SearchModal loaderPulse                     |

### Responsive Breakpoints

| Breakpoint         | Behavior                                                                                                         |
| ------------------ | ---------------------------------------------------------------------------------------------------------------- |
| Desktop (>768px)   | Full layout, ↑ arrow trigger, keyboard hints visible, avatars shown                                              |
| Tablet (481-768px) | Clock button trigger, slightly taller panel (45vh), avatars shown, keyboard hints hidden                         |
| Mobile (≤480px)    | Clock button trigger, taller panel (50vh), avatars hidden, larger touch targets (56px), simplified result layout |

### Accessibility

- **ARIA**: Navigator panel has `role="listbox"`, items have `role="option"`, `aria-selected` on active item
- **Focus management**: Focus stays in input while navigating with arrows. Enter activates selection.
- **Screen reader**: Announce "Message navigator opened, showing N messages" on activation
- **Announce selection**: "Selected: message by [author], [relative time]" on arrow navigation
- **Reduced motion**: Disable slide/stagger animations, use instant opacity transitions
- **Keyboard-only**: Fully operable without mouse (Up/Down/Enter/Escape)
- **Color contrast**: All text meets WCAG AA (4.5:1 ratio) against panel background

## Technical Approach

### Components Affected

| Component                                | Change        | Details                                                    |
| ---------------------------------------- | ------------- | ---------------------------------------------------------- |
| apps/web/components/chat                 | New           | `MessageNavigator/` component directory                    |
| apps/web/components/chat                 | New           | `MessageNavigator.tsx` - main navigator panel              |
| apps/web/components/chat                 | New           | `MessageNavigator.module.css` - styles                     |
| apps/web/components/chat                 | New           | `NavigatorResultItem.tsx` - individual result row          |
| apps/web/components/chat/MessageComposer | Modify        | Add Up arrow handler, navigator mode state                 |
| apps/web/stores                          | New or Modify | Navigator state (search query, filters, results)           |
| services/chat                            | Modify        | Add search-by-author endpoint (if not covered by F010 API) |
| apps/gateway/routes                      | Modify        | Proxy navigator search endpoint                            |
| packages/types                           | Modify        | Navigator types (NavigatorFilter, NavigatorResult)         |

### Interface Contract

```typescript
// Types
interface NavigatorFilter {
  authorId?: string;
  authorName?: string;    // For display in pill
  channelId?: string;
  channelName?: string;   // For display in pill
  query?: string;         // Free-text search
}

interface NavigatorResult {
  message: Message;
  highlights?: string[];  // Content snippets with <mark> tags
}

// REST API (could reuse F010 search endpoint)
GET /api/v1/channels/:channelId/messages/search
  ?q=string              // Search text
  &authorId=string       // Filter by author
  &limit=20              // Results per page
  &before=string         // Cursor for pagination

// Response
{
  results: NavigatorResult[];
  hasMore: boolean;
}

// Alternative: reuse F010's server-wide search with channelId filter
GET /api/v1/servers/:serverId/search
  ?q=string
  &channelId=string
  &authorId=string
  &limit=20
```

### Data Strategy

1. **Client-first**: For default view (own messages) and simple filters, filter locally from the message store's already-loaded messages
2. **API fallback**: When local results are insufficient (scrolled far back, or searching with text query), fetch from the API
3. **Debounce**: 300ms debounce on text search to avoid excessive API calls
4. **Cache**: Cache navigator results per (channelId + filters) for the session
5. **Pagination**: Load 20 results at a time, infinite scroll within the navigator panel

### State Management

```typescript
// Navigator state (in messages store or separate navigator store)
interface NavigatorState {
  isOpen: boolean;
  filters: NavigatorFilter;
  results: NavigatorResult[];
  selectedIndex: number;
  isLoading: boolean;
  hasMore: boolean;
}
```

## Test Cases

| Scenario                         | Given                        | When                            | Then                                         |
| -------------------------------- | ---------------------------- | ------------------------------- | -------------------------------------------- |
| Open navigator                   | Input is empty, focused      | Press Up arrow                  | Navigator opens with own messages            |
| Open navigator (non-empty input) | Input has text               | Press Up arrow                  | Normal cursor movement (no navigator)        |
| Navigate results                 | Navigator open               | Press Up/Down                   | Selection moves between results              |
| Jump to message                  | Result selected              | Press Enter                     | Navigator closes, channel scrolls to message |
| Dismiss                          | Navigator open               | Press Escape                    | Navigator closes, input returns to normal    |
| Text search                      | Navigator open               | Type "api docs"                 | Results filter to matching messages          |
| Author filter                    | Navigator open               | Type @bloom, select             | Filter pill appears, shows bloom's messages  |
| Channel filter                   | Navigator open               | Type #backend, select           | Filter pill appears, scope changes           |
| Remove filter                    | Filter pill shown            | Click ✕ or backspace when empty | Filter removed, results update               |
| No results                       | Search has no matches        | View navigator                  | Empty state with helpful message             |
| Mobile trigger                   | On mobile device             | Tap clock button                | Navigator opens                              |
| Scroll to offscreen message      | Selected message not in view | Press Enter                     | Fetches context, scrolls to message          |

## Dependencies

- **Requires**: F004 (Real-time Messaging) - messages must exist
- **Complements**: F010 (Message Search) - shares search API infrastructure
- **Uses**: MentionAutocomplete data source for @user resolution
- **Uses**: Channel list data for #channel resolution

## Open Questions

- [ ] Should the navigator remember the last filter state when reopened within the same session?
- [ ] Should there be a keyboard shortcut to open navigator directly in @user mode? (e.g., Ctrl+Shift+Up)
- [ ] Maximum number of results to show before requiring a text search?
- [ ] Should the navigator support `from:me before:yesterday` syntax (advanced, phase 2)?
- [ ] Should selected message be highlighted permanently (like a pin) or just temporarily?

## Future Enhancements

- **Message preview on hover**: Show full message in a tooltip for long truncated messages
- **Quick actions**: After jumping, offer "Reply", "React", "Pin" as quick actions
- **Recent searches**: Remember and suggest recent navigator searches
- **Cross-channel view**: "All my messages today" across all channels
- **Advanced syntax**: `from:bloom in:#general before:2024-01-01 has:link`
