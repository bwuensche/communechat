---
name: react-18-to-19-migration
description: >
  Migrate a React 18 application to React 19 and adopt its new features. Use this skill whenever the
  user wants to upgrade from React 18 to React 19, modernize a React codebase, adopt React 19 hooks
  (useActionState, useFormStatus, useOptimistic, use), remove forwardRef, adopt the React Compiler,
  replace manual memoization (useMemo, useCallback, React.memo), use document metadata in components,
  adopt form Actions, or fix React 19 breaking changes. Also trigger when the user mentions "React 19",
  "upgrade React", "migrate React", "React migration", "React Compiler", "remove forwardRef",
  "useActionState", or any React 19 feature by name. If the user is working on a React project and
  mentions modernization or performance improvements, consider whether this skill applies.
---

# React 18 → 19 Migration Skill

React 19 was released stable on December 5, 2024. It introduces significant new APIs, deprecates
legacy patterns, and ships the React Compiler (stable v1.0 October 2025) for automatic memoization.
React 19.1 followed in June 2025, and React 19.2 in October 2025 (adding `<Activity>`, `useEffectEvent`,
View Transitions support, and performance tracks in DevTools).

Since React 19 may be beyond the training data cutoff, this skill bundles authoritative reference
material. **Read the relevant reference files before making changes.**

## Migration Philosophy

A successful migration follows three phases:

1. **Prepare** — Audit the codebase while still on React 18.3, fix deprecated patterns, update
   third-party dependencies.
2. **Upgrade** — Bump `react` and `react-dom` to ^19.0.0, fix breaking changes, run codemods.
3. **Adopt** — Incrementally refactor to use React 19 features (new hooks, ref-as-prop, Actions,
   React Compiler, document metadata, etc.).

Never try to do all three at once. Ship each phase as a separate deliverable. The "adopt" phase can
(and should) be spread across many PRs.

---

## Phase 1: Preparation (still on React 18)

Before touching the React version:

1. **Upgrade to React 18.3** — It is identical to 18.2 but adds deprecation warnings for every
   API removed in 19. Run the app and fix all console warnings.

2. **Audit third-party dependencies** — Many libraries pin `react` as a peer dependency. Check
   compatibility:

   ```bash
   npm outdated | grep -E 'react|react-dom'
   ```

   Key libraries to check: React Router (needs ≥7.0 for React 19), MUI, Formik, Redux,
   styled-components, Framer Motion, react-query/TanStack Query, react-helmet → see metadata
   migration. Upgrade or find alternatives before proceeding.

3. **Remove deprecated patterns** — Read `references/breaking-changes.md` for the full list.
   The most impactful ones:
   - Remove `PropTypes` usage → migrate to TypeScript or remove
   - Remove `defaultProps` on function components → use ES6 default parameters
   - Remove string refs → use `useRef` or callback refs
   - Remove legacy `contextTypes` / `getChildContext` → use `createContext`
   - Remove `ReactDOM.render()` → already should be `createRoot` since React 18
   - Remove `ReactDOM.hydrate()` → already should be `hydrateRoot` since React 18
   - Remove `react-test-renderer` usage → migrate to `@testing-library/react`

4. **Run the official codemods** to automate common replacements:

   ```bash
   npx codemod@latest react/19/migration-recipe
   ```

   This runs: `replace-reactdom-render`, `replace-string-ref`, `replace-act-import`,
   `replace-use-form-state`, `prop-types-typescript`.

5. **Ensure your test suite is green** — A clean pass on React 18.3 is your safety net.

---

## Phase 2: Upgrade

1. **Bump versions**:

   ```bash
   npm install react@^19.0.0 react-dom@^19.0.0
   ```

   For TypeScript projects, also update types:

   ```bash
   npm install @types/react@latest @types/react-dom@latest
   ```

   Then run the TypeScript codemods:

   ```bash
   npx types-react-codemod@latest preset-19 ./src
   ```

2. **Fix build errors** — The most common issues are:
   - `useRef` now requires an initial argument: `useRef<T>(null)` instead of `useRef<T>()`
   - Ref objects are always mutable now (no more `Readonly<RefObject>`)
   - Implicit returns in ref callbacks now error (TypeScript will catch these)
   - `ReactElement` type is stricter — may need explicit generics with `cloneElement`

3. **Fix runtime errors** — Run the app and test suite. Common issues:
   - Stricter hydration error reporting (see `references/breaking-changes.md`)
   - `useEffect` cleanup timing is stricter
   - Concurrent rendering is now the default behavior
   - Error handling changes in `createRoot` / `hydrateRoot` (new `onCaughtError`,
     `onUncaughtError`, `onRecoverableError` options)

4. **Update ESLint**:
   ```bash
   npm install eslint-plugin-react-hooks@latest
   ```
   The v6+ uses flat config by default and includes React Compiler lint rules.

---

## Phase 3: Adopt New Features

This is the rewarding part. Read the relevant reference files for each feature:

### Quick Reference: What to Adopt and When

| Feature                                           | Impact                                   | Reference File                                     | Priority                 |
| ------------------------------------------------- | ---------------------------------------- | -------------------------------------------------- | ------------------------ |
| `ref` as prop (remove `forwardRef`)               | Low risk, high cleanup                   | `references/new-features.md` § Ref as Prop         | High                     |
| `<Context>` as provider                           | Low risk, small cleanup                  | `references/new-features.md` § Context Provider    | Medium                   |
| Document metadata (`<title>`, `<meta>`, `<link>`) | Medium risk (replaces react-helmet)      | `references/new-features.md` § Document Metadata   | Medium                   |
| Form Actions (`<form action={fn}>`)               | Medium, changes form patterns            | `references/new-features.md` § Actions             | High                     |
| `useActionState`                                  | Medium, replaces form boilerplate        | `references/new-features.md` § useActionState      | High                     |
| `useFormStatus`                                   | Low, enhances form UX                    | `references/new-features.md` § useFormStatus       | Medium                   |
| `useOptimistic`                                   | Medium, new UX pattern                   | `references/new-features.md` § useOptimistic       | Medium                   |
| `use()` API                                       | Medium, replaces useEffect data fetching | `references/new-features.md` § use API             | Medium                   |
| React Compiler                                    | High impact, auto-memoization            | `references/react-compiler.md`                     | High (after stabilizing) |
| Resource preloading APIs                          | Low, performance win                     | `references/new-features.md` § Resource Preloading | Low                      |
| Custom Elements support                           | Niche                                    | `references/new-features.md` § Custom Elements     | Low                      |

### Workflow for Each Feature

For every feature adoption:

1. Read the corresponding section in the reference file
2. Search the codebase for the pattern being replaced
3. Refactor one file as a proof-of-concept
4. Verify tests pass and behavior is identical
5. Apply the pattern across the codebase
6. Commit as a focused, reviewable PR

---

## Reference Files

Read these before making changes — they contain the authoritative API details, code examples,
TypeScript types, gotchas, and before/after migration patterns:

- **`references/breaking-changes.md`** — Full list of removed/changed APIs, TypeScript type
  changes, error handling changes, hydration changes. Read this during Phase 1 and 2.
- **`references/new-features.md`** — All new React 19 APIs with signatures, examples, and
  migration patterns (ref-as-prop, Actions, new hooks, metadata, use API, Context shorthand,
  resource preloading, custom elements). Read this during Phase 3.
- **`references/react-compiler.md`** — React Compiler v1.0 setup, configuration (Vite, Next.js,
  Babel), how automatic memoization works, when to keep manual useMemo/useCallback, ESLint
  integration, troubleshooting. Read this when adopting the compiler.

---

## Useful Commands

```bash
# Run all codemods at once
npx codemod@latest react/19/migration-recipe

# TypeScript type codemods
npx types-react-codemod@latest preset-19 ./src

# Remove forwardRef codemod
npx codemod react/19/remove-forward-ref --target ./src

# Check React Compiler health
npx react-compiler-healthcheck ./src

# Install React Compiler
npm install -D babel-plugin-react-compiler@latest
```

---

## Common Pitfalls

- **Don't skip React 18.3**: it surfaces deprecation warnings that save hours of debugging.
- **Don't upgrade all deps at once**: upgrade React first, then fix breakage, then upgrade
  libraries one by one.
- **Formik has known issues with React 19's batched updates** — use `React.flushSync()` around
  `resetForm()` calls, or migrate to React Hook Form or conform.
- **Libraries using `react-test-renderer`**: it's deprecated. Migrate tests to
  `@testing-library/react`.
- **Third-party types**: some libraries ship `@types/react` < 19. You may need `overrides` /
  `resolutions` in package.json to force consistent React types.
- **Don't remove `useMemo`/`useCallback` manually before adopting the React Compiler** — they're
  still useful without the compiler.
