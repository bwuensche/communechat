# Design System (packages/design-system)

Design tokens, themes, and CSS primitives for all Commune apps.

## Structure

```
src/
├── index.ts        # Barrel export for TypeScript tokens
├── css/
│   ├── tokens.css  # CSS custom properties (colors, spacing, typography)
│   ├── reset.css   # CSS reset / normalize
│   └── base.css    # Base element styles
├── tokens/
│   ├── index.ts    # Token barrel export
│   ├── colors.ts   # Color palette
│   ├── spacing.ts  # Spacing scale
│   ├── typography.ts # Font stacks, sizes, weights
│   └── motion.ts   # Animation/transition tokens
└── themes/
    ├── index.ts    # Theme barrel export
    ├── types.ts    # Theme type definitions
    ├── dark.ts     # Dark theme values
    └── light.ts    # Light theme values
```

## Package Exports

```typescript
import "@commune/design-system/css/tokens.css"; // CSS custom properties
import "@commune/design-system/css/reset.css"; // CSS reset
import "@commune/design-system/css/base.css"; // Base styles
import { tokens } from "@commune/design-system/tokens"; // TS tokens
import { darkTheme, lightTheme } from "@commune/design-system/themes";
```

## Conventions

- CSS tokens use `--commune-` prefix for custom properties
- All apps must import `tokens.css`, `reset.css`, and `base.css` in their entry point
- Prefer CSS custom properties over TS token values in component styles
- See `DESIGN_SYSTEM.md` in this package for the full design spec (fonts, palette, spacing scale)

## Ownership

- **Lead owns** this package — token changes cascade to all apps
