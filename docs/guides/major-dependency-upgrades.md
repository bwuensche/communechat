# Major Dependency Upgrades

Checklist of pending major version bumps. Each section explains the key advantages and lists the migration steps required.

---

## TypeScript 5 → 6

**Why upgrade:**

- Several unsafe compiler options that masked real type errors are now removed (notably `suppressImplicitAnyIndexErrors`, `suppressExcessPropertyErrors`). Upgrading forces latent bugs into the open before they cause runtime issues.
- `strict` is on by default, meaning new projects and IDE installs get full safety without manual config.
- Eliminates AMD/UMD/SystemJS output formats — reduces config surface area.
- Migration tooling available: `npx @andrewbranch/ts5to6` automates most changes.

**Tasks:**

- [ ] Run `npx @andrewbranch/ts5to6` from repo root and review the diff
- [ ] Remove any `suppressImplicitAnyIndexErrors` / `suppressExcessPropertyErrors` from `tsconfig*.json` files
- [ ] Bump `"typescript"` to `^6.0.0` in root `package.json` and all workspace `package.json` files that list it as devDep
- [ ] Run `pnpm tsc --noEmit` across all packages and fix all new errors
- [ ] Run `pnpm lint` and `pnpm test` — ensure clean pass

---

## Vite 7 → 8 and @vitejs/plugin-react 5 → 6

> These two must be upgraded together — plugin-react 6 requires Vite 8.

**Why upgrade:**

- Vite 8 replaces Rollup + esbuild with **Rolldown** (Rust) and **Oxc** — production builds are 10–30× faster and dev server cold-start is significantly reduced. No code changes required to benefit.
- Bundle output is more deterministic (Rolldown parallelises chunk splitting differently from Rollup).
- `plugin-react` 6 drops the Babel transform dependency entirely — smaller install footprint and faster HMR.

**Tasks:**

- [x] Bump `vite` to `^8.0.0` in `apps/web/package.json` and `apps/admin/package.json`
- [x] Bump `@vitejs/plugin-react` to `^6.0.0` in both apps
- [x] Search `vite.config.*` files for `build.rollupOptions` — rename to `build.rolldownOptions` where used
- [x] Remove any Babel-related config from `vite.config.*` (no longer needed with plugin-react 6)
- [x] Run `pnpm build` for `apps/web` and `apps/admin` — verify output is correct
- [x] Run `pnpm dev` and confirm HMR works as expected

---

## Vitest 3 → 4

> Requires Vite 8 — do this after the Vite upgrade above.

**Why upgrade:**

- Browser-mode testing is now built-in and first-class (no separate package needed).
- Performance improvements aligned with Vite 8/Rolldown.
- Cleaner API: `test()` options are now the 2nd argument, not the 3rd.

**Tasks:**

- [x] Complete the Vite 7→8 upgrade first
- [x] Bump `vitest` to `^4.0.0` in all `package.json` files that list it
- [x] Remove `poolMatchGlobs` and `environmentMatchGlobs` from `vitest.config.*` files — these options were removed; use `projects` instead if needed
- [x] Audit test files for `test('name', options, fn)` calls — move options to 2nd arg position (`test('name', fn, options)` is no longer valid)
- [x] Run `pnpm test` — ensure all tests pass

---

## Zod 3 → 4 and @hono/zod-validator 0.2 → 0.7

> These must be upgraded together — `@hono/zod-validator` 0.7 targets Zod 4.

**Why upgrade:**

- Zod 4 parsing is **10–100× faster** and produces a significantly smaller bundle (~50% reduction). Given Zod is used in every API route for validation, this directly improves gateway latency and cold-start.
- Tree-shakeable: unused validators are eliminated from production builds.
- `@hono/zod-validator` 0.7 exposes typed error details aligned with the new Zod 4 issue format.

**Tasks:**

- [x] Bump `zod` to `^4.0.0` in all `package.json` files
- [x] Bump `@hono/zod-validator` to `^0.7.0` in `apps/gateway/package.json` and `apps/admin-gateway/package.json`
- [x] Replace shorthand string validators: `z.string().email()` → `z.email()`, `z.string().url()` → `z.url()`, `z.string().uuid()` → `z.uuid()`
- [x] Replace `error.errors` with `error.issues` everywhere in error-handling code
- [x] Fix all `z.record(valueType)` calls — Zod 4 requires explicit key type: `z.record(z.string(), valueType)`
- [x] Audit `.default()` usage — Zod 4 applies defaults on parse, not on schema construction; verify behavior is unchanged
- [x] Run `pnpm tsc --noEmit` and `pnpm test` — fix all breakages

---

## jose 5 → 6

**Why upgrade:**

- ESM-only — aligns with the project's Bun/ESM runtime and eliminates the CommonJS compatibility shim overhead.
- Uses the native Web Crypto API (`CryptoKey`) instead of Node.js `KeyObject` — works natively in Bun without polyfills.
- Smaller footprint; no Node.js crypto module dependency at runtime.

**Tasks:**

- [x] Bump `jose` to `^6.0.0` in `apps/gateway/package.json` and any other packages that use it
- [x] Replace `PEMImportOptions` with `KeyImportOptions` in all `importPKCS8` / `importSPKI` / `importJWK` call sites
- [x] Verify that any `KeyObject` references are replaced with `CryptoKey` — typically this is transparent if keys are only created/used via `jose` APIs
- [x] Run JWT-related integration tests to confirm sign/verify round-trips work

---

## Zustand 4 → 5

**Why upgrade:**

- Built on `useSyncExternalStore` (React 18 primitive) — eliminates the "tearing" class of state bugs where different components briefly see different store snapshots during concurrent renders.
- Leaner runtime: removes legacy subscription compatibility code.
- Subscription-based selectors behave more predictably under React 18's concurrent features (Suspense, transitions).

**Tasks:**

- [x] Bump `zustand` to `^5.0.0` in `apps/web/package.json`
- [x] Confirm React version is ≥ 18 (it already is) — Zustand 5 requires React 18+
- [x] Replace any stores created with `createWithEqualityFn` + custom equality functions — in Zustand 5 use `import { createWithEqualityFn } from 'zustand/traditional'` (moved to subpath export)
- [x] Wrap selector objects with `useShallow()` where stores use object selectors: `useStore(s => ({ a: s.a, b: s.b }))` → `useStore(useShallow(s => ({ a: s.a, b: s.b })))`
- [x] Search all store test files — mock pattern `vi.mock("../lib/rpc", ...)` is unaffected, but any mock of `zustand` internals may need updating
- [x] Run `pnpm test` for `apps/web` and smoke-test UI state in the browser

---

## argon2 0.31 → 0.44

**Why upgrade:**

- Ships **prebuilt binaries** for common platforms by default — no compilation step needed in CI or Docker builds. This directly addresses the existing pain point documented in LEARNINGS (Bun vs Node argon2 native build issues).
- Requires Node ≥ 18 (already satisfied — Node 22 is in use).
- Maintenance: security patches are only backported to 0.40+.

> **Note:** The gateway Dockerfiles already mark `argon2` as `--external` in the Bun build step and reinstall it natively in the runtime stage. Test the full Docker build after upgrading.

**Tasks:**

- [ ] Bump `argon2` to `^0.44.0` in `apps/gateway/package.json` and `apps/admin-gateway/package.json`
- [ ] Rebuild Docker images locally: `docker build -f apps/gateway/Dockerfile .`
- [ ] Confirm argon2 hashing works in the running container (login / password change endpoints)
- [ ] Update LEARNINGS.md if the Bun/Node argon2 build issue is resolved by this upgrade

---

## ESLint 9 → 10

**Why upgrade:**

- **Flat config is now the only config format** — the legacy `.eslintrc.*` / `extends` / `plugins` object format is removed. This simplifies plugin resolution and eliminates mysterious plugin version conflicts.
- Requires Node ≥ 20 (already satisfied — Node 22 is in use).
- JSX is no longer special-cased in the parser — explicit `ecmaFeatures: { jsx: true }` is required in any config that processes JSX/TSX files; this surfaces any implicit JSX parsing that was silently working.

**Tasks:**

- [ ] Bump `eslint` to `^10.0.0` in root `package.json`
- [ ] Verify `eslint.config.*` (flat config) is already in place — if `.eslintrc.*` files still exist, migrate them first using `npx @eslint/migrate-config`
- [ ] Add `ecmaFeatures: { jsx: true }` to language options for any config block that processes `.tsx` / `.jsx` files
- [ ] Run `pnpm lint` and fix any new errors or plugin compatibility issues
- [ ] Update any ESLint plugins that don't yet support ESLint 10 (check peer dep warnings after bumping)

---

## Stylelint 16 → 17

**Why upgrade:**

- **ESM-only** — aligns with the project's ESM-first tooling; eliminates CJS compat overhead.
- Requires Node ≥ 20 (already satisfied).
- Cleaner programmatic API: `result.code` replaces the deprecated `output` property (relevant if custom scripts invoke Stylelint programmatically).
- The built-in GitHub formatter was removed — use the community `stylelint-formatter-github` package if GitHub annotations are needed in CI.

**Tasks:**

- [ ] Bump `stylelint` to `^17.0.0` in root `package.json` and `packages/stylelint-plugin-commune/package.json`
- [ ] Bump `stylelint-config-*` and any other stylelint plugin packages to versions that declare stylelint 17 as a peer dep
- [ ] If CI uses `--formatter github`, switch to `stylelint-formatter-github` package or remove the flag
- [ ] Replace any programmatic `output` references with `result.code` in custom scripts
- [ ] Run `pnpm lint` and verify the custom `stylelint-plugin-commune` rules still work under v17
