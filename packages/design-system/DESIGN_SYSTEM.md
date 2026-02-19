# Commune Design System

A comprehensive design system for building consistent, accessible, and distinctive user interfaces.

## Quick Start

```typescript
// Import CSS in your app entry point
import "@commune/design-system/css/tokens.css";
import "@commune/design-system/css/reset.css";
import "@commune/design-system/css/base.css";

// Import tokens in components
import {
  colorPrimitives,
  spacing,
  fontFamilies,
} from "@commune/design-system/tokens";

// Theme switching
import { setTheme, toggleTheme } from "@commune/design-system/themes";
```

## Design Philosophy

- **Dark-first**: Chat apps thrive in dark mode - it's the default
- **Distinctive**: Unique teal accent palette, avoiding generic purple/blue
- **Warm neutrals**: Subtle brown undertone for a cozy feel
- **High contrast**: Accessibility-first text and interactive elements
- **Semantic naming**: Tokens describe intent, not just values

## Tokens

### Colors

#### Primitives

Use semantic colors instead of primitives when possible.

```css
/* Neutral palette (warm grays) */
var(--color-neutral-50) through var(--color-neutral-950)

/* Primary accent (teal) */
var(--color-primary-50) through var(--color-primary-950)

/* Status colors */
var(--color-success-*), var(--color-warning-*), var(--color-error-*), var(--color-info-*)
```

#### Semantic Colors

```css
/* Backgrounds */
var(--color-bg-base)       /* Main app background */
var(--color-bg-elevated)   /* Sidebars, panels */
var(--color-bg-overlay)    /* Modals, dropdowns */
var(--color-bg-subtle)     /* Hover states */

/* Text */
var(--color-text-primary)   /* Main content */
var(--color-text-secondary) /* Less important */
var(--color-text-muted)     /* Disabled, placeholders */
var(--color-text-inverse)   /* On accent backgrounds */

/* Borders */
var(--color-border-default)
var(--color-border-subtle)
var(--color-border-strong)

/* Interactive elements */
var(--color-interactive-default)
var(--color-interactive-hover)
var(--color-interactive-active)
var(--color-interactive-muted)

/* Overlays (modal/dialog backdrops) */
var(--color-overlay-light)     /* 60% opacity - subtle overlay */
var(--color-overlay-default)   /* 70% opacity - standard modal */
var(--color-overlay-heavy)     /* 80% opacity - emphasized modal */
var(--color-overlay-opaque)    /* 90% opacity - nearly solid */

/* RGB variants (for custom alpha values) */
var(--color-primary-500-rgb)   /* Use with rgba(): rgba(var(--color-primary-500-rgb), 0.5) */
var(--color-error-500-rgb)     /* Use with rgba(): rgba(var(--color-error-500-rgb), 0.5) */
var(--color-success-500-rgb)
var(--color-warning-500-rgb)
var(--color-info-500-rgb)
var(--color-white-rgb)
var(--color-black-rgb)
```

### Typography

#### Font Families

```css
var(--font-display)  /* Satoshi - headings, emphasis */
var(--font-body)     /* General Sans - body text, UI */
var(--font-mono)     /* JetBrains Mono - code */
```

**IMPORTANT**: Only use these fonts. Inter, Roboto, Arial, and system fonts are banned.

#### Font Sizes

```css
var(--text-xs)    /* 0.75rem / 12px */
var(--text-sm)    /* 0.875rem / 14px */
var(--text-base)  /* 1rem / 16px */
var(--text-lg)    /* 1.125rem / 18px */
var(--text-xl)    /* 1.25rem / 20px */
var(--text-2xl)   /* 1.5rem / 24px */
var(--text-3xl)   /* 1.875rem / 30px */
var(--text-4xl)   /* 2.25rem / 36px */
var(--text-5xl)   /* 3rem / 48px */
```

#### Font Weights

```css
var(--font-regular)   /* 400 */
var(--font-medium)    /* 500 */
var(--font-semibold)  /* 600 */
var(--font-bold)      /* 700 */
var(--font-black)     /* 900 */
```

### Spacing

4px base unit scale:

```css
var(--space-1)   /* 0.25rem / 4px */
var(--space-2)   /* 0.5rem / 8px */
var(--space-3)   /* 0.75rem / 12px */
var(--space-4)   /* 1rem / 16px */
var(--space-5)   /* 1.25rem / 20px */
var(--space-6)   /* 1.5rem / 24px */
var(--space-8)   /* 2rem / 32px */
var(--space-10)  /* 2.5rem / 40px */
var(--space-12)  /* 3rem / 48px */
var(--space-16)  /* 4rem / 64px */
var(--space-20)  /* 5rem / 80px */
var(--space-24)  /* 6rem / 96px */
```

### Border Radius

```css
var(--radius-none)     /* 0 */
var(--radius-sm)       /* 0.25rem */
var(--radius-default)  /* 0.5rem */
var(--radius-md)       /* 0.625rem */
var(--radius-lg)       /* 0.75rem */
var(--radius-xl)       /* 1rem */
var(--radius-2xl)      /* 1.5rem */
var(--radius-full)     /* 9999px */
```

### Shadows

```css
var(--shadow-sm)
var(--shadow-default)
var(--shadow-md)
var(--shadow-lg)
var(--shadow-xl)
var(--shadow-inner)
var(--shadow-none)
```

### Motion

#### Durations

```css
var(--duration-instant)  /* 0ms */
var(--duration-fast)     /* 100ms */
var(--duration-normal)   /* 200ms */
var(--duration-slow)     /* 300ms */
var(--duration-slower)   /* 500ms */
var(--duration-slowest)  /* 700ms */
```

#### Easings

```css
var(--ease-linear)
var(--ease-smooth)    /* Standard easing */
var(--ease-snappy)    /* Quick start, smooth end */
var(--ease-spring)    /* Overshoot effect */
var(--ease-bounce)    /* Bouncy effect */
var(--ease-dramatic)  /* Slow start and end */
```

### Z-Index

```css
var(--z-base)      /* 0 */
var(--z-dropdown)  /* 1000 */
var(--z-sticky)    /* 1100 */
var(--z-modal)     /* 1200 */
var(--z-popover)   /* 1300 */
var(--z-tooltip)   /* 1400 */
var(--z-toast)     /* 1500 */
```

## Themes

### Dark Theme (Default)

The dark theme is applied by default. No additional configuration needed.

### Light Theme

```typescript
import { setTheme } from "@commune/design-system/themes";

// Set light theme
setTheme("light");

// Or toggle between themes
import { toggleTheme } from "@commune/design-system/themes";
toggleTheme();
```

Or use the data attribute directly:

```html
<html data-theme="light"></html>
```

## Usage Examples

### Button Component

```tsx
function Button({ children, variant = "primary" }) {
  return (
    <button
      style={{
        padding: "var(--space-2) var(--space-4)",
        fontSize: "var(--text-sm)",
        fontWeight: "var(--font-medium)",
        fontFamily: "var(--font-body)",
        backgroundColor: "var(--color-interactive-default)",
        color: "var(--color-text-inverse)",
        borderRadius: "var(--radius-default)",
        transition: "background-color var(--duration-fast) var(--ease-smooth)",
      }}
    >
      {children}
    </button>
  );
}
```

### Card Component

```tsx
function Card({ children }) {
  return (
    <div
      style={{
        padding: "var(--space-5)",
        backgroundColor: "var(--color-bg-elevated)",
        border: "1px solid var(--color-border-subtle)",
        borderRadius: "var(--radius-lg)",
        boxShadow: "var(--shadow-md)",
      }}
    >
      {children}
    </div>
  );
}
```

## Anti-Patterns

**DO NOT:**

- Use hardcoded colors (`#1cadb3`, `rgb(...)`)
- Use generic fonts (Inter, Roboto, Arial, system fonts)
- Use hardcoded spacing values (`16px`, `1rem`)
- Use purple gradients on white backgrounds
- Create inconsistent spacing or sizing

**DO:**

- Use CSS custom properties (`var(--color-primary-500)`)
- Use the designated font families (`var(--font-display)`, etc.)
- Use spacing scale (`var(--space-4)`)
- Follow the design system color palette
- Maintain consistent rhythm with the spacing scale

## File Structure

```
packages/design-system/
├── src/
│   ├── index.ts           # Main exports
│   ├── tokens/
│   │   ├── colors.ts      # Color primitives and semantic colors
│   │   ├── typography.ts  # Font families, sizes, weights
│   │   ├── spacing.ts     # Spacing, radii, shadows, z-index
│   │   ├── motion.ts      # Durations, easings, transitions
│   │   └── index.ts
│   ├── themes/
│   │   ├── dark.ts        # Dark theme definition
│   │   ├── light.ts       # Light theme definition
│   │   ├── types.ts       # Theme types
│   │   └── index.ts
│   └── css/
│       ├── tokens.css     # CSS custom properties
│       ├── reset.css      # CSS reset
│       └── base.css       # Base element styles
└── DESIGN_SYSTEM.md       # This file
```
