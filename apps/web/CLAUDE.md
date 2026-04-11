# Web Client (apps/web)

React frontend for Commune. All work in this directory MUST follow these rules.

## Design System (MANDATORY)

1. **Use `/frontend-design` skill** before creating any new UI components
2. **Import from `@commune/design-system`** — never hardcode colors, spacing, or typography
3. **Use CSS custom properties** — `var(--color-*)`, `var(--space-*)`, `var(--font-*)`
4. **Reference docs** — see [Design System Docs](../../packages/design-system/DESIGN_SYSTEM.md)

### Required Imports (app entry point)

```typescript
import "@commune/design-system/css/tokens.css";
import "@commune/design-system/css/reset.css";
import "@commune/design-system/css/base.css";
```

### Forbidden Patterns

| Pattern                              | Use Instead                                 |
| ------------------------------------ | ------------------------------------------- |
| Hardcoded colors (`#1cadb3`)         | `var(--color-primary-500)`                  |
| Generic fonts (Inter, Arial, Roboto) | `var(--font-display)` or `var(--font-body)` |
| Hardcoded spacing (`16px`, `1rem`)   | `var(--space-4)`                            |
| Purple gradients on white            | Follow design system palette                |
| System fonts (`-apple-system`)       | Use designated font families                |
| `!important`                         | Fix specificity properly                    |
| Browser `alert()`/`confirm()`        | Use modal components                        |

### Token Reference

| Category   | CSS Variable Pattern                 | Example                                             |
| ---------- | ------------------------------------ | --------------------------------------------------- |
| Colors     | `var(--color-*)`                     | `var(--color-bg-base)`, `var(--color-text-primary)` |
| Typography | `var(--font-*)`, `var(--text-*)`     | `var(--font-display)`, `var(--text-lg)`             |
| Spacing    | `var(--space-*)`                     | `var(--space-4)`, `var(--space-8)`                  |
| Borders    | `var(--radius-*)`                    | `var(--radius-default)`, `var(--radius-lg)`         |
| Shadows    | `var(--shadow-*)`                    | `var(--shadow-md)`, `var(--shadow-lg)`              |
| Motion     | `var(--duration-*)`, `var(--ease-*)` | `var(--duration-fast)`, `var(--ease-smooth)`        |

## Component Structure

```
src/components/{domain}/
├── ComponentName/
│   ├── ComponentName.tsx           # Component logic
│   ├── ComponentName.module.css    # Scoped styles (design tokens only)
│   ├── ComponentName.test.tsx      # Tests
│   └── index.ts                    # REQUIRED barrel export
```

Domain directories: `admin/`, `chat/`, `dm/`, `server/`, `voice/`, `shared/`

Import via domain barrels: `import { X } from "@/components/{domain}"`

## State Management

- **Zustand** stores in `src/stores/` — one per domain
- Map-indexed data (e.g., `Map<parentId, Item[]>`)
- Nonce-based optimistic updates with WS reconciliation
- API calls via typed RPC client (`src/lib/rpc.ts`)

## Accessibility

- Semantic HTML, `aria-labels` on interactive elements
- Focus traps for modals/dialogs
- Keyboard navigation support (Tab order, Escape closes)
- Never use `tabIndex > 0`
