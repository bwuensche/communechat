# React Compiler Reference

The React Compiler (formerly "React Forget") is a build-time tool that automatically applies
memoization to React components and hooks. It was released as stable v1.0 on October 7, 2025.
It eliminates the need for manual `useMemo`, `useCallback`, and `React.memo` in most cases.

## Table of Contents

1. [What It Does](#what-it-does)
2. [Installation & Setup](#installation--setup)
3. [How It Works](#how-it-works)
4. [When Manual Memoization Is Still Needed](#when-manual-memoization-is-still-needed)
5. [ESLint Integration](#eslint-integration)
6. [Incremental Adoption](#incremental-adoption)
7. [Troubleshooting](#troubleshooting)

---

## What It Does

The React Compiler is a Babel plugin that analyzes your components at build time and automatically
inserts memoization. It:

- Skips unnecessary re-renders by memoizing component output based on prop equality
- Memoizes expensive calculations automatically (equivalent of `useMemo`)
- Stabilizes function references (equivalent of `useCallback`)
- Memoizes even in cases where manual hooks can't be used (e.g., after early returns,
  in conditional branches)

### Production Results (Meta)

- Up to 12% faster initial page loads
- More than 2.5× faster interactions
- Neutral memory usage

### Mental Model

Before the compiler, a parent re-rendering caused all children to re-render regardless of props.
With the compiler, components effectively behave as if wrapped in `React.memo` with all their
values memoized — a component only re-renders when its props or state semantically change.

---

## Installation & Setup

### Prerequisites

- React 17 or later (for React <19, add `react-compiler-runtime`)
- A Babel-compatible build system

### Install

```bash
npm install -D --save-exact babel-plugin-react-compiler@latest
```

The `--save-exact` flag is important because the compiler's memoization behavior may change
between patch versions. Pin the version and manually verify updates.

### Vite Configuration

```ts
// vite.config.ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [
    react({
      babel: {
        plugins: [
          ["babel-plugin-react-compiler", {}],
          // For React 18 or earlier:
          // ['babel-plugin-react-compiler', { target: '18' }],
        ],
      },
    }),
  ],
});
```

### Next.js Configuration

```js
// next.config.js
module.exports = {
  experimental: {
    reactCompiler: true,
  },
};
```

### Babel Configuration (generic)

```json
// babel.config.json
{
  "plugins": [["babel-plugin-react-compiler", {}]]
}
```

### For React 17/18 Projects

If you're not yet on React 19, install the runtime package and specify a target:

```bash
npm install react-compiler-runtime
```

```json
{
  "plugins": [["babel-plugin-react-compiler", { "target": "18" }]]
}
```

---

## How It Works

### Purity Analysis

At compile time, the compiler performs a purity analysis on each component:

1. Checks if the component function is pure (no side effects during render)
2. Ensures props are not mutated
3. Ensures no non-deterministic values are read during render (`Date.now()`, `Math.random()`)
4. Injects equality checks around each prop to skip re-renders when props haven't changed

### De-optimization ("De-opts")

If the compiler detects impure patterns, it "de-opts" and falls back to a full render for that
component. Patterns that cause de-opts:

- Mutating props or state during render
- Reading from mutable refs inside render (outside of event handlers)
- Using non-deterministic functions during render (`Math.random()`, `Date.now()`)
- Closing over mutable variables that change between renders
- Side effects during render (API calls, DOM manipulation, subscriptions)

When the compiler de-opts a component, it leaves that component's rendering behavior unchanged
(no automatic memoization applied). The rest of the app still benefits.

### What Gets Memoized

- Component output (JSX elements)
- Hook dependencies
- Callback functions (equivalent of `useCallback`)
- Computed values (equivalent of `useMemo`)
- Context consumers (only re-render when the consumed slice changes)
- Conditional branches and early returns (unlike manual `useMemo`, which can't cross these)

---

## When Manual Memoization Is Still Needed

The compiler handles the vast majority of cases, but keep `useMemo`/`useCallback` for:

1. **Effect dependencies requiring precise identity control** — If a memoized value is used as an
   `useEffect` dependency and you need guaranteed stability:

   ```tsx
   const config = useMemo(() => ({ endpoint, timeout }), [endpoint, timeout]);
   useEffect(() => {
     const client = createClient(config);
     return () => client.close();
   }, [config]);
   ```

2. **External library requirements** — Some libraries require stable references via
   `useMemo`/`useCallback`.

3. **Class components** — Use `React.memo()` for class-based components the compiler doesn't
   analyze.

4. **Imperative APIs** — Refs or animation handles that require guaranteed persistent identity.

### Recommendation

For new code, rely on the compiler for memoization. Add `useMemo`/`useCallback` only when you
have a specific need for identity control. Do not proactively add manual memoization "just in
case" — this can obscure compiler analysis and add unnecessary overhead.

---

## ESLint Integration

React Compiler 1.0 ships with ESLint rules integrated into `eslint-plugin-react-hooks`:

```bash
npm install eslint-plugin-react-hooks@latest
```

The `recommended` and `recommended-latest` presets include compiler-specific rules that detect:

- Violations of the Rules of React (impure components, mutating props)
- Unsupported syntax patterns
- Code that would cause de-opts

You can use the ESLint plugin **without installing the compiler** — it's a good way to audit
your codebase for compatibility before adoption.

### Flat Config (ESLint 9+)

```js
// eslint.config.js
import reactHooks from "eslint-plugin-react-hooks";

export default [
  {
    plugins: { "react-hooks": reactHooks },
    rules: reactHooks.configs["recommended-latest"].rules,
  },
];
```

---

## Incremental Adoption

You don't have to compile your entire codebase at once. The compiler supports gradual rollout:

### Opt-in by Directory

Configure the compiler to only process specific directories:

```json
{
  "plugins": [
    [
      "babel-plugin-react-compiler",
      {
        "sources": ["src/components/**"]
      }
    ]
  ]
}
```

### Opt-out Individual Components

Use the `'use no memo'` directive to exclude a component from compilation:

```tsx
function LegacyComponent() {
  "use no memo";
  // This component won't be compiled
  return <div>{/* impure code that de-opts */}</div>;
}
```

### Health Check

Before adopting, run the health check tool to identify potential issues:

```bash
npx react-compiler-healthcheck ./src
```

This reports:

- Number of components that can be compiled
- Number of de-opts and their reasons
- Violations of the Rules of React

---

## Troubleshooting

### Component Not Being Memoized

1. Run the ESLint rules to check for violations
2. Check for mutations during render
3. Check for non-deterministic calls
4. Use the React DevTools (19.2+) performance tracks to see compiler decisions
5. Try the React Compiler Playground (online tool) to see the compiled output

### Unexpected Behavior After Compilation

1. The compiler may change `useEffect` firing timing due to memoization
2. Pin the compiler version (`--save-exact`) to avoid surprises from patch updates
3. Run your full test suite — E2E tests are particularly valuable
4. Check for `finally` clauses or conditional branches inside `try-catch` (may be unsupported)

### Performance Regression

Rare, but possible if the compiler adds memoization overhead to components that re-render with
entirely new props every time. Check with React DevTools profiler.

---

## Migration Strategy: Removing Manual Memoization

After the compiler is stable in your project:

1. **Do not immediately remove all `useMemo`/`useCallback`** — they serve as documentation of
   intent and are harmless with the compiler enabled.
2. Gradually remove them in future PRs when touching related code.
3. Keep them for the specific cases listed in "When Manual Memoization Is Still Needed."
4. Use the ESLint rules to identify where manual memoization is redundant.
5. Always run the full test suite after removing manual memoization.
