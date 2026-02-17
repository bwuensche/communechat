# Feature: Enhanced Slash Command Autocomplete

**ID**: F030 | **Status**: ✅ Done | **Priority**: P1 | **Size**: S

## What

Improved slash command autocomplete with fuzzy search, recent commands history, and command preview panel for better command discovery and usability.

## Why

The original autocomplete required exact prefix matching, making it difficult to discover commands or fix typos. Users frequently using the same commands had to scroll through the full list every time. Adding fuzzy search, recent commands tracking, and visual previews significantly improves command discoverability and efficiency.

## Acceptance Criteria

- [x] Fuzzy matching for command names (e.g., "sndb" matches "soundboard")
- [x] Recent commands section showing up to 3 most recently used commands per server
- [x] Command preview panel showing full description and options before selection
- [x] Recent commands persisted in localStorage per server (30-day TTL)
- [x] Match highlighting in fuzzy search results
- [x] Responsive design - preview panel hidden on mobile screens

## Technical Approach

### Components Affected

| Component                 | Change | Details                                                                     |
| ------------------------- | ------ | --------------------------------------------------------------------------- |
| `command-search.ts`       | New    | Custom fuzzy search algorithm with no external dependencies                 |
| `recentCommands.ts`       | New    | Zustand store with localStorage persistence and 30-day TTL                  |
| `CommandPreviewPanel.tsx` | New    | Preview panel showing command details and options                           |
| `CommandAutocomplete.tsx` | Modify | Integrated fuzzy search, recent commands, and preview panel                 |
| `MessageComposer.tsx`     | Modify | Pass serverId prop to CommandAutocomplete for server-scoped recent commands |

### Implementation Details

**Fuzzy Search Algorithm** (`apps/web/src/lib/command-search.ts`):

- Character-by-character matching with skip support
- Score calculation based on consecutive matches and position
- No external dependencies (custom implementation)
- 22 unit tests covering edge cases

**Recent Commands Store** (`apps/web/src/stores/recentCommands.ts`):

- Zustand store with localStorage persistence
- Server-scoped command history (separate list per server)
- 30-day TTL with automatic expiration
- Max 3 recent commands per server
- 15 unit tests covering persistence and expiration

**Preview Panel** (`apps/web/src/components/CommandAutocomplete/CommandPreviewPanel.tsx`):

- Displays selected command's full description
- Shows command options/parameters
- Hidden on mobile screens (<768px)
- Keyboard-accessible with arrow navigation

### Interface Contract

```typescript
// Fuzzy search function
export function fuzzySearch(
  commands: SlashCommand[],
  query: string,
): Array<SlashCommand & { score: number; matchIndices: number[] }>;

// Recent commands store
interface RecentCommandsStore {
  recentCommands: Record<string, RecentCommand[]>;
  addCommand: (serverId: string, command: SlashCommand) => void;
  getRecentCommands: (serverId: string) => SlashCommand[];
  clearServer: (serverId: string) => void;
}

// Recent command entry
interface RecentCommand {
  command: SlashCommand;
  lastUsedAt: number;
}
```

### Data Changes

**No database changes** - Recent commands stored in browser localStorage only:

```typescript
// localStorage key: "recent-commands"
{
  "server-uuid-1": [
    {
      "command": { "name": "soundboard", ... },
      "lastUsedAt": 1705516800000
    }
  ]
}
```

## Test Cases

| Scenario          | Given                               | When                      | Then                                          |
| ----------------- | ----------------------------------- | ------------------------- | --------------------------------------------- |
| Fuzzy match       | Commands list includes "soundboard" | User types "sndb"         | "soundboard" appears with highlighted matches |
| Recent commands   | User ran "/roll" 5 times            | User types "/"            | "/roll" appears at top of autocomplete        |
| Preview panel     | User hovers over command            | Preview panel opens       | Shows full description and options            |
| Mobile responsive | User on mobile (<768px)             | User opens autocomplete   | Preview panel hidden, only list shown         |
| TTL expiration    | Command used 31 days ago            | User opens autocomplete   | Old command not in recent list                |
| Server scoping    | Commands used in Server A           | User switches to Server B | Different recent commands list shown          |

## Dependencies

- **Requires**: F004 (WebSocket) - Slash commands registered via built-in command system
- **Blocks**: None

## Files Modified

**Created**:

- `apps/web/src/lib/command-search.ts` - Fuzzy search implementation
- `apps/web/src/lib/command-search.test.ts` - 22 unit tests
- `apps/web/src/stores/recentCommands.ts` - Recent commands store
- `apps/web/src/stores/recentCommands.test.ts` - 15 unit tests
- `apps/web/src/components/CommandAutocomplete/CommandPreviewPanel.tsx` - Preview panel

**Modified**:

- `apps/web/src/components/CommandAutocomplete/CommandAutocomplete.tsx` - Integration
- `apps/web/src/components/CommandAutocomplete/CommandAutocomplete.module.css` - Styling
- `apps/web/src/components/MessageComposer/MessageComposer.tsx` - Pass serverId prop

## Testing

**Unit Tests**: 37 total

- 22 tests for fuzzy search algorithm (edge cases, scoring, match highlighting)
- 15 tests for recent commands store (persistence, TTL, server scoping)

**Manual Testing**:

- Verified fuzzy matching with various typos and abbreviations
- Confirmed recent commands persist across browser refresh
- Tested mobile responsive behavior
- Verified keyboard navigation through commands and preview panel
- Tested server switching clears/loads correct recent commands

## Open Questions

None - Feature complete and deployed.
