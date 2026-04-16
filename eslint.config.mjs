import js from "@eslint/js";
import tseslint from "typescript-eslint";
import security from "eslint-plugin-security";
import reactHooks from "eslint-plugin-react-hooks";

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.turbo/**",
      "**/coverage/**",
      "**/.next/**",
      "scripts/**",
    ],
  },
  {
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/no-explicit-any": "warn",
    },
  },
  // React hooks + compiler rules (frontend only)
  // eslint-plugin-react-hooks v6 includes React Compiler lint rules.
  // Compiler rules are set to "warn" to surface violations without blocking CI
  // while we audit and fix them. Promote to "error" once clean.
  {
    files: ["apps/web/src/**/*.{ts,tsx}"],
    ...reactHooks.configs["recommended-latest"][0],
    rules: {
      // Classic hooks rules — standard severities
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      // Compiler rules — warn (not error) while stabilizing
      "react-hooks/static-components": "warn",
      "react-hooks/use-memo": "warn",
      "react-hooks/component-hook-factories": "warn",
      "react-hooks/preserve-manual-memoization": "warn",
      "react-hooks/immutability": "warn",
      "react-hooks/globals": "warn",
      "react-hooks/refs": "warn",
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/error-boundaries": "warn",
      "react-hooks/purity": "warn",
      "react-hooks/set-state-in-render": "warn",
      "react-hooks/config": "warn",
      "react-hooks/gating": "warn",
    },
  },
  // No console.log in backend production code — use structured logging via @commune/utils/logger
  {
    files: [
      "apps/gateway/src/**/*.ts",
      "apps/admin-gateway/src/**/*.ts",
      "packages/*/src/**/*.ts",
    ],
    ignores: [
      "**/__tests__/**",
      "**/__integration__/**",
      "**/*.test.ts",
      "**/scripts/**",
      "**/test-utils/**",
    ],
    rules: {
      "no-console": "error",
    },
  },
  // Security hardening — prevent code injection patterns in backend
  {
    files: [
      "apps/gateway/src/**/*.ts",
      "apps/admin-gateway/src/**/*.ts",
      "packages/*/src/**/*.ts",
    ],
    ignores: [
      "**/__tests__/**",
      "**/__integration__/**",
      "**/*.test.ts",
      "**/*.test.tsx",
    ],
    rules: {
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
      "prefer-promise-reject-errors": "error",
      "no-promise-executor-return": "error",
      "no-template-curly-in-string": "warn",
    },
  },
  // Test files: allow `any` for mock casts (e.g., `(db.query.foo as any).mockResolvedValue(...)`)
  // Vitest mocks require escaping through `any` because vi.fn() returns
  // `Mock<...>` which is not assignable to the mocked module's type.
  // Production code is fully typed — this override only applies to test files.
  {
    files: [
      "**/__tests__/**/*.ts",
      "**/__integration__/**/*.ts",
      "**/*.test.ts",
      "**/*.test.tsx",
    ],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
  // Security plugin rules
  {
    plugins: { security },
    rules: {
      "security/detect-object-injection": "warn",
      "security/detect-non-literal-regexp": "warn",
      "security/detect-unsafe-regex": "error",
      "security/detect-buffer-noassert": "error",
      "security/detect-child-process": "warn",
      "security/detect-disable-mustache-escape": "error",
      "security/detect-eval-with-expression": "error",
      "security/detect-no-csrf-before-method-override": "error",
      "security/detect-non-literal-fs-filename": "warn",
      "security/detect-non-literal-require": "warn",
      "security/detect-possible-timing-attacks": "warn",
      "security/detect-pseudoRandomBytes": "error",
    },
  },
  // commune-cli: disable FS-path and object-injection security advisories.
  // The CLI owns its filesystem paths (profile location derived from repo
  // root + known filenames — not user input), its pretty-renderer iterates
  // controlled object keys, and the schema walker stores metadata on a
  // symbol key by design. These rules fire on every file and none of the
  // hits are real — silencing them at the package level is cleaner than
  // scattering per-line eslint-disable comments across the package.
  {
    files: ["tools/commune-cli/**/*.ts"],
    rules: {
      "security/detect-non-literal-fs-filename": "off",
      "security/detect-object-injection": "off",
    },
  },
);
