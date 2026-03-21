# React Compiler Reference

The React Compiler (formerly "React Forget") is a build-time Babel plugin that automatically
applies memoization to React components and hooks. Stable v1.0 was released October 7, 2025.

## Table of Contents

1. [What It Does](#what-it-does)
2. [Installation & Setup](#installation--setup)
3. [How Automatic Memoization Works](#how-automatic-memoization-works)
4. [Purity Requirements](#purity-requirements)
5. [De-optimization Triggers](#de-optimization-triggers)
6. [When Manual Memoization Is Still Needed](#when-manual-memoization-is-still-needed)
7. [Escape Hatch: 'use no memo'](#escape-hatch)
8. [Incremental Adoption](#incremental-adoption)
9. [ESLint Integration](#eslint-integration)
10. [Troubleshooting](#troubleshooting)

---

## What It Does

The compiler analyzes components at build time and automatically inserts memoization equivalent to:

- `React.memo` — skips re-renders when props haven't changed
- `useMemo` — memoizes computed values
- `useCallback` — stabilizes function references

It goes further than manual memoization:

- Works across conditional branches and early returns
- Memoizes partial JSX subtrees
- Optimizes context consumers to re-render only when the consumed slice changes

### Production Results (Meta)

- Up to 12% faster initial page loads
- Over 2.5× faster interactions
- Neutral memory usage

---

## Installation & Setup

### Prerequisites

- React 17 or later (for React <19, also install `react-compiler-runtime`)
- A Babel-compatible build system (Vite, Next.js, Webpack, etc.)

### Install

```bash
npm install -D --save-exact babel-plugin-react-compiler@latest
```

Pin the version with `--save-exact`. Memoization behavior may change between patches.

### Vite

```ts
// vite.config.ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [
    react({
      babel: {
        plugins: [["babel-plugin-react-compiler", {}]],
      },
    }),
  ],
});
```

### Next.js 15+

```js
// next.config.js
module.exports = {
  experimental: {
    reactCompiler: true,
  },
};
```

### Babel (generic)

```json
{
  "plugins": [["babel-plugin-react-compiler", {}]]
}
```

### For React 17/18 (not yet on React 19)

```bash
npm install react-compiler-runtime
```

```json
{
  "plugins": [["babel-plugin-react-compiler", { "target": "18" }]]
}
```

---

## How Automatic Memoization Works

### Build-Time Analysis

For each component and hook, the compiler:

1. Performs a **purity analysis** — verifies no side effects during render
2. Identifies all **reactive values** (props, state, context)
3. Traces which **outputs** (JSX, computed values, callbacks) depend on which inputs
4. Inserts **equality checks** so outputs are only recomputed when their inputs change

### What Gets Memoized

| What                        | Equivalent Manual Pattern                   |
| --------------------------- | ------------------------------------------- |
| Component JSX output        | `React.memo(Component)`                     |
| Computed values             | `useMemo(() => compute(a, b), [a, b])`      |
| Callback functions          | `useCallback((x) => fn(x, state), [state])` |
| Hook return values          | `useMemo` inside custom hooks               |
| Conditional/branched values | Not possible manually — compiler advantage  |
| Context value slices        | Automatic fine-grained subscriptions        |

### Mental Model

After compilation, every component behaves as if it were wrapped in `React.memo` with all
internal values memoized. A component only re-renders when its props, state, or consumed context
values **semantically change** (shallow equality).

---

## Purity Requirements

The compiler requires components to follow the **Rules of React**:

1. **No side effects during render** — don't call APIs, mutate DOM, write to globals, or log
   during the render phase
2. **Don't mutate props** — props are read-only
3. **Don't mutate state directly** — always use `setState` / dispatch
4. **Don't read mutable refs during render** — refs should only be read in effects and event
   handlers
5. **No non-deterministic values during render** — don't call `Math.random()` or `Date.now()`
   in the render path

These rules are the same rules React has always had, but the compiler enforces them strictly
because it relies on purity to safely memoize.

---

## De-optimization Triggers

When the compiler detects impure patterns, it **de-opts** the component — leaving it uncompiled
with no automatic memoization. The rest of the app still benefits.

### Patterns That Cause De-opts

```tsx
// ❌ Mutating props
function Bad({ items }) {
  items.push(newItem); // Mutates the prop array
  return <List items={items} />;
}

// ❌ Side effect during render
function Bad() {
  console.log("rendered"); // Side effect
  return <div />;
}

// ❌ Non-deterministic render
function Bad() {
  return <div>{Math.random()}</div>;
}

// ❌ Reading mutable ref during render
function Bad({ ref }) {
  const value = ref.current; // Ref read in render
  return <div>{value}</div>;
}
```

### Patterns That Are Fine

```tsx
// ✅ Reading state and props
function Good({ name }) {
  const [count, setCount] = useState(0);
  return (
    <div>
      {name}: {count}
    </div>
  );
}

// ✅ Creating new objects/arrays (not mutating)
function Good({ items }) {
  const sorted = [...items].sort(); // Creates a new array
  return <List items={sorted} />;
}

// ✅ Side effects in event handlers
function Good() {
  const handleClick = () => {
    console.log("clicked"); // Fine — not during render
  };
  return <button onClick={handleClick}>Click</button>;
}

// ✅ Side effects in effects
function Good() {
  useEffect(() => {
    document.title = "Hello"; // Fine — in an effect
  });
  return <div />;
}
```

---

## When Manual Memoization Is Still Needed

The compiler handles most cases. Keep `useMemo`/`useCallback` only for:

1. **Effect dependencies needing precise identity** — When a value is a `useEffect` dependency
   and you need guaranteed referential stability:

   ```tsx
   const config = useMemo(() => ({ endpoint, timeout }), [endpoint, timeout]);
   useEffect(() => {
     const client = createClient(config);
     return () => client.close();
   }, [config]);
   ```

2. **External library contracts** — Some libraries (e.g., animation libraries) require stable
   references that the compiler might not recognize.

3. **Class components** — The compiler only analyzes function components and hooks.

4. **Imperative APIs** — Animation handles, ref-based measurements where identity matters.

### Recommendation for New Code

Write plain React. Don't add `useMemo`/`useCallback` preemptively. If you observe a performance
issue or an effect re-firing unexpectedly, then consider manual memoization for that specific
case.

---

## Escape Hatch

### 'use no memo'

Opt out individual components or hooks from compilation:

```tsx
function LegacyWidget() {
  "use no memo";
  // This component won't be compiled
  // Useful for components with known impure patterns that can't be refactored yet
  return <div>...</div>;
}
```

### When to Use It

- Components with known impurity that you plan to fix later
- Components that interact with external mutation-heavy libraries
- Debugging — to isolate whether a bug is compiler-related

---

## Incremental Adoption

### Opt-in by Directory

Only compile specific directories:

```json
{
  "plugins": [
    [
      "babel-plugin-react-compiler",
      {
        "sources": ["src/components/**", "src/hooks/**"]
      }
    ]
  ]
}
```

### Adoption Strategy

1. **Run the healthcheck** to assess compatibility:

   ```bash
   npx react-compiler-healthcheck ./src
   ```

   Reports: components that can be compiled, de-opts and their reasons, Rules of React violations.

2. **Enable for a single directory** (e.g., shared components)

3. **Fix de-opted components** using ESLint rules as guidance

4. **Expand** to more directories as confidence grows

5. **Enable globally** once most components compile cleanly

---

## ESLint Integration

The compiler ships ESLint rules via `eslint-plugin-react-hooks` (v6+):

```bash
npm install eslint-plugin-react-hooks@latest
```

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

The rules detect:

- Rules of React violations (mutations, impure render)
- Patterns that cause de-opts
- Incorrect hook dependencies
- Unsupported syntax

You can use the ESLint plugin **without the compiler** to audit readiness.

---

## Troubleshooting

### Component Not Being Memoized

1. Run ESLint with the compiler rules
2. Check for mutations during render
3. Check for non-deterministic calls (`Math.random`, `Date.now`)
4. Check for ref reads during render
5. Use the React Compiler Playground (online) to see compiled output
6. Use React DevTools 19.2+ Performance Tracks to see compiler decisions

### Unexpected Behavior After Compilation

1. Verify `useEffect` timing — memoization may change when effects fire
2. Pin the compiler version and don't auto-update patches
3. Run E2E tests — they catch behavioral regressions the compiler might introduce
4. Check `try-catch` with `finally` — some patterns are unsupported

### Performance Regression (Rare)

Possible if the compiler adds memoization overhead to components that always receive new props.
Profile with React DevTools to identify. Consider `'use no memo'` for such components.

### Removing Manual Memoization

After the compiler is stable in your project:

1. Don't rush to remove `useMemo`/`useCallback` — they're harmless with the compiler
2. Remove gradually when touching related code
3. Keep manual memoization for the specific cases listed above
4. Always run tests after removing manual memoization
