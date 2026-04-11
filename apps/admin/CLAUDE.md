# Admin Web Client (apps/admin)

React frontend for platform administration. Deployed behind VPN alongside admin-gateway.

## Design System (MANDATORY)

Same rules as `apps/web` — all design system rules apply here.

1. **Import from `@commune/design-system`** — never hardcode colors, spacing, or typography
2. **Use CSS custom properties** — `var(--color-*)`, `var(--space-*)`, `var(--font-*)`
3. **Reference docs** — see [Design System Docs](../../packages/design-system/DESIGN_SYSTEM.md)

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
| `!important`                         | Fix specificity properly                    |
| Browser `alert()`/`confirm()`        | Use modal components                        |

## Key Differences from apps/web

- **Root-level routes** — `/users`, `/servers`, `/settings` (not `/admin/users`)
- **Own auth flow** — login page at `/login`, auth store talks to admin-gateway (port 3005)
- **RPC client** — imports `AdminAppType` from `@commune/admin-gateway` (not main gateway)
- **No WebSocket** — admin app is REST-only, no real-time updates
- **No public routes** — every route except `/login` requires authentication + global admin

## Component Structure

```
src/
├── components/Admin/        # Admin UI components (layout, visualizations, modals)
├── pages/                   # Page components (Dashboard, Users, Servers, etc.)
├── stores/                  # Zustand stores (auth, admin, adminFeedback)
├── lib/                     # Utilities (rpc, api, api-helpers)
└── App.tsx                  # Route configuration
```

## State Management

- **Zustand** stores in `src/stores/` — `auth.ts`, `admin.ts`, `adminFeedback.ts`
- API calls via typed RPC client (`src/lib/rpc.ts`)
- Auth store handles login, logout, token refresh (12-min interval)

## Accessibility

- Semantic HTML, `aria-labels` on interactive elements
- Focus traps for modals/dialogs
- Keyboard navigation support (Tab order, Escape closes)
- Never use `tabIndex > 0`
