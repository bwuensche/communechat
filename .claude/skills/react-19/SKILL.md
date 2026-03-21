---
name: react-19
description: >
  Comprehensive knowledge base for developing with React 19.x (19.0–19.2+). Use this skill whenever
  the user is building a React 19 application, writing React 19 components, using React 19 hooks
  (useActionState, useFormStatus, useOptimistic, use, useEffectEvent), working with React Server
  Components, Server Actions, the React Compiler, the Activity component, ViewTransition, form
  Actions, document metadata, resource preloading, or any React 19-specific API. Also trigger when
  the user mentions "React 19", "RSC", "Server Components", "Server Actions", "use server",
  "use client", "React Compiler", "Activity component", "ViewTransition", "useEffectEvent",
  "useActionState", or asks how to build something in modern React. If the user is writing React
  code and doesn't specify a version, assume React 19 and consult this skill. This skill covers
  idiomatic patterns, not migration — see react-18-to-19-migration for upgrade paths.
---

# React 19 Development Skill

React 19 is the current stable major version (19.0 December 2024, 19.1 March 2025, 19.2 October
2025, latest patch 19.2.1 December 2025). It introduces a fundamentally new programming model
centered on Server Components, Actions, automatic memoization via the React Compiler, and
declarative async patterns.

**Read the relevant reference file before writing code.** The reference files contain API
signatures, TypeScript types, code examples, and gotchas that are critical for correctness.

---

## Quick Decision Guide

Use this to decide which reference file to read based on the task:

| Task                                                                                   | Reference File                           |
| -------------------------------------------------------------------------------------- | ---------------------------------------- |
| New hooks: `useActionState`, `useFormStatus`, `useOptimistic`, `use`, `useEffectEvent` | `references/hooks-and-apis.md`           |
| Form handling, async transitions, pending states                                       | `references/hooks-and-apis.md` § Actions |
| `<Activity>`, `<ViewTransition>`, document metadata, resource preloading               | `references/components-and-dom.md`       |
| Server Components, Server Actions, `'use client'`, `'use server'`, RSC patterns        | `references/server-components.md`        |
| React Compiler setup, automatic memoization, `'use no memo'`                           | `references/react-compiler.md`           |
| Architecture, project setup, idiomatic patterns, TypeScript, testing                   | `references/patterns.md`                 |

---

## Core Mental Model

React 19 changes how you think about React applications:

### 1. Server-First by Default

Components are Server Components unless marked with `'use client'`. Server Components run on the
server (or at build time), can access databases/filesystems directly, and send zero JavaScript to
the client. Only components that need interactivity (state, effects, event handlers, browser APIs)
should be Client Components.

### 2. Actions Replace Manual Async State Management

The old pattern of `useState` + `useEffect` + manual `isPending` / `error` state for async
operations is replaced by Actions — async functions passed to `startTransition`, form `action`
props, or `useActionState`. React automatically handles pending states, error handling, and
optimistic updates.

### 3. The Compiler Handles Memoization

The React Compiler (stable v1.0, October 2025) is a build-time Babel plugin that automatically
memoizes components, callbacks, and computed values. You no longer need `useMemo`, `useCallback`,
or `React.memo` in most cases. Write plain React; the compiler optimizes.

### 4. Refs Are Just Props

`forwardRef` is deprecated. Pass `ref` as a regular prop to function components. Ref callbacks
can return cleanup functions.

### 5. Async Is a First-Class Citizen

- `use()` reads Promises and Context during render (can be called conditionally)
- Server Components can be `async` functions
- `<Suspense>` is the universal loading boundary
- `useEffectEvent` captures the latest values without adding effect dependencies

---

## Project Setup (New Project)

For a new React 19 project, the recommended stacks are:

### Framework-based (recommended)

```bash
# Next.js 15+ (most mature RSC support)
npx create-next-app@latest --ts

# Remix / React Router 7+ (Vite-based, RSC support evolving)
npx create-remix@latest
```

### Vite SPA (no server, client-only)

```bash
npm create vite@latest my-app -- --template react-ts
cd my-app
npm install react@^19 react-dom@^19
npm install -D @types/react@latest @types/react-dom@latest
```

### Add the React Compiler (any setup)

```bash
npm install -D --save-exact babel-plugin-react-compiler@latest
```

Then read `references/react-compiler.md` for configuration per bundler.

### ESLint

```bash
npm install -D eslint-plugin-react-hooks@latest
```

Use the `recommended-latest` preset which includes React Compiler rules.

---

## Reference Files

Read these before writing code involving the relevant APIs:

- **`references/hooks-and-apis.md`** — All new React 19 hooks (`useActionState`,
  `useFormStatus`, `useOptimistic`, `use`, `useEffectEvent`), Actions, async transitions,
  `useDeferredValue` initialValue. Includes signatures, TypeScript types, and full examples.

- **`references/components-and-dom.md`** — New components (`<Activity>`, `<ViewTransition>`),
  document metadata (`<title>`, `<meta>`, `<link>` in components), resource preloading APIs
  (`preload`, `preinit`, `preconnect`, `prefetchDNS`), Custom Elements support, ref-as-prop,
  ref cleanup functions, `<Context>` as provider.

- **`references/server-components.md`** — React Server Components architecture, `'use client'`
  and `'use server'` directives, Server Actions, async Server Components, data fetching patterns,
  composition rules (what can import what), serialization boundaries, Suspense streaming,
  Partial Pre-rendering (19.2), `cacheSignal`.

- **`references/react-compiler.md`** — React Compiler v1.0 setup (Vite, Next.js, Babel),
  how automatic memoization works, purity requirements, de-optimization triggers, `'use no memo'`
  escape hatch, incremental adoption, ESLint integration, healthcheck, troubleshooting.

- **`references/patterns.md`** — Idiomatic React 19 patterns and best practices: project
  structure, TypeScript patterns, error handling, testing strategies, performance optimization,
  common anti-patterns to avoid, and a decision matrix for choosing between patterns.
