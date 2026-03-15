#!/usr/bin/env node
/**
 * Frontend API call validator.
 *
 * Scans store files in apps/web/src/stores/ to extract HTTP API calls,
 * then compares them against ROUTE_SECURITY_POLICIES to detect drift
 * between frontend and backend route definitions.
 *
 * Usage:
 *   node --import tsx scripts/validate-frontend-api-calls.ts
 */

import * as fs from "node:fs";
import * as path from "node:path";
import ts from "typescript";

import {
  ROUTE_SECURITY_POLICIES,
  routePolicyKey,
  type RouteMethod,
} from "../apps/gateway/src/platform/route-security";

type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

interface ExtractedCall {
  method: HttpMethod;
  urlPattern: string; // e.g. /api/v1/servers/:serverId
  file: string; // relative path
  line: number;
}

const ROOT = path.resolve(__dirname, "..");
const STORES_DIR = path.join(ROOT, "apps/web/src/stores");

const API_HELPER_METHODS: Record<string, HttpMethod> = {
  apiFetch: "GET", // default; actual method overridden if options specify one
  apiGet: "GET",
  apiPost: "POST",
  apiPut: "PUT",
  apiPatch: "PATCH",
  apiDelete: "DELETE",
};

// --------------------------------------------------------------------------
// TS AST helpers
// --------------------------------------------------------------------------

function parseSourceFile(filePath: string): ts.SourceFile {
  const text = fs.readFileSync(filePath, "utf8");
  return ts.createSourceFile(
    filePath,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
}

/**
 * Collect top-level `const FOO = "..."` string constant declarations.
 * Used to resolve API_BASE and similar constants in template literals.
 */
function collectStringConstants(
  sourceFile: ts.SourceFile,
): Map<string, string> {
  const constants = new Map<string, string>();

  for (const stmt of sourceFile.statements) {
    if (!ts.isVariableStatement(stmt)) continue;
    for (const decl of stmt.declarationList.declarations) {
      if (
        ts.isIdentifier(decl.name) &&
        decl.initializer &&
        ts.isStringLiteral(decl.initializer)
      ) {
        constants.set(decl.name.text, decl.initializer.text);
      }
    }
  }

  return constants;
}

function stripQuery(url: string): string {
  const qIdx = url.indexOf("?");
  if (qIdx !== -1) return url.slice(0, qIdx);
  return url;
}

/**
 * Normalizes a template literal URL to a route pattern.
 * Resolves known constants (e.g. API_BASE) and converts dynamic
 * expressions like `${serverId}` to `:serverId`.
 * Strips query parameters.
 */
function normalizeTemplateLiteral(
  node: ts.TemplateLiteral,
  sourceFile: ts.SourceFile,
  constants: Map<string, string>,
): string | null {
  if (ts.isNoSubstitutionTemplateLiteral(node)) {
    return stripQuery(node.text);
  }

  if (!ts.isTemplateExpression(node)) return null;

  let result = node.head.text;

  for (const span of node.templateSpans) {
    const exprText = span.expression.getText(sourceFile);

    // Check if this expression is a known constant (e.g. API_BASE)
    if (ts.isIdentifier(span.expression)) {
      const constValue = constants.get(span.expression.text);
      if (constValue !== undefined) {
        result += constValue;
        result += span.literal.text;
        continue;
      }
    }

    // Convert dynamic expressions to param names:
    // - ${someVar} → :someVar
    // - ${some.thing} → :thing (use last segment)
    // - ${encodeURIComponent(someVar)} → :someVar
    let paramName = exprText;

    // Unwrap encodeURIComponent(...)
    const encodeMatch = paramName.match(/^encodeURIComponent\(([^)]+)\)$/);
    if (encodeMatch) {
      paramName = encodeMatch[1]!;
    }

    // Unwrap user?.id or user.id style
    if (paramName.includes(".")) {
      const parts = paramName.replace(/\?/g, "").split(".");
      paramName = parts[parts.length - 1]!;
    }

    // Unwrap || "" or ?? "" fallbacks
    paramName = paramName.replace(/\s*(\|\||[?]{2})\s*["'].*$/, "").trim();

    // Clean non-identifier chars
    paramName = paramName.replace(/[^a-zA-Z0-9_]/g, "");

    if (paramName) {
      result += `:${paramName}`;
    } else {
      result += ":param";
    }

    result += span.literal.text;
  }

  return stripQuery(result);
}

/**
 * Determine the HTTP method from a fetch() call.
 * Looks at the second argument (options object) for `method: 'POST'` etc.
 * Defaults to GET.
 */
function extractMethodFromFetchOptions(
  args: ts.NodeArray<ts.Expression>,
  _sourceFile: ts.SourceFile,
): HttpMethod {
  if (args.length < 2) return "GET";

  const optionsArg = args[1];
  if (!optionsArg || !ts.isObjectLiteralExpression(optionsArg)) return "GET";

  for (const prop of optionsArg.properties) {
    if (
      ts.isPropertyAssignment(prop) &&
      ts.isIdentifier(prop.name) &&
      prop.name.text === "method" &&
      ts.isStringLiteral(prop.initializer)
    ) {
      const method = prop.initializer.text.toUpperCase();
      if (["GET", "POST", "PUT", "PATCH", "DELETE"].includes(method)) {
        return method as HttpMethod;
      }
    }
  }

  return "GET";
}

/**
 * Resolve the URL from the first argument of fetch() or api helper.
 * Handles:
 * - Template literals: `${API_BASE}/servers/${serverId}`
 * - String literals: "/api/v1/health"
 */
function resolveUrlArg(
  arg: ts.Expression,
  sourceFile: ts.SourceFile,
  constants: Map<string, string>,
  isApiHelper: boolean,
): string | null {
  // Template literal
  if (ts.isTemplateExpression(arg) || ts.isNoSubstitutionTemplateLiteral(arg)) {
    let url = normalizeTemplateLiteral(arg, sourceFile, constants);
    if (!url) return null;

    // For api helpers, the path doesn't include /api/v1
    if (isApiHelper && !url.startsWith("/api/v1")) {
      url = `/api/v1${url}`;
    }

    return url;
  }

  // Plain string literal
  if (ts.isStringLiteral(arg)) {
    let url = stripQuery(arg.text);
    if (isApiHelper && !url.startsWith("/api/v1")) {
      url = `/api/v1${url}`;
    }
    return url;
  }

  // Bare identifier referencing a known constant (e.g. fetch(API_BASE, ...))
  if (ts.isIdentifier(arg)) {
    const constValue = constants.get(arg.text);
    if (constValue) {
      return stripQuery(constValue);
    }
  }

  return null;
}

/**
 * Extract all HTTP API calls from a single store file.
 */
function extractCallsFromFile(filePath: string): ExtractedCall[] {
  const sourceFile = parseSourceFile(filePath);
  const constants = collectStringConstants(sourceFile);
  const relPath = path.relative(ROOT, filePath);
  const calls: ExtractedCall[] = [];

  function walk(node: ts.Node): void {
    if (ts.isCallExpression(node)) {
      const expr = node.expression;
      const args = node.arguments;

      // Pattern 1: fetch(`${API_BASE}/...`, { method: 'POST' })
      if (ts.isIdentifier(expr) && expr.text === "fetch" && args.length >= 1) {
        const firstArg = args[0]!;
        const url = resolveUrlArg(firstArg, sourceFile, constants, false);

        if (url && url.startsWith("/api/v1")) {
          const method = extractMethodFromFetchOptions(args, sourceFile);
          const line =
            sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile))
              .line + 1;
          calls.push({ method, urlPattern: url, file: relPath, line });
        }
      }

      // Pattern 2: apiGet(`/servers/${serverId}/agents`), apiPost(...), etc.
      if (ts.isIdentifier(expr) && expr.text in API_HELPER_METHODS) {
        const helperName = expr.text;
        const defaultMethod = API_HELPER_METHODS[helperName]!;

        if (args.length >= 1) {
          const firstArg = args[0]!;
          const url = resolveUrlArg(firstArg, sourceFile, constants, true);

          if (url && url.startsWith("/api/v1")) {
            // For apiFetch, check if options override the method
            let method = defaultMethod;
            if (helperName === "apiFetch" && args.length >= 2) {
              method = extractMethodFromFetchOptions(args, sourceFile);
            }

            const line =
              sourceFile.getLineAndCharacterOfPosition(
                node.getStart(sourceFile),
              ).line + 1;
            calls.push({ method, urlPattern: url, file: relPath, line });
          }
        }
      }
    }

    ts.forEachChild(node, walk);
  }

  walk(sourceFile);
  return calls;
}

// --------------------------------------------------------------------------
// Matching logic
// --------------------------------------------------------------------------

/**
 * Build a set of all backend route policy keys for comparison.
 */
function buildPolicyKeySet(): Set<string> {
  return new Set(
    ROUTE_SECURITY_POLICIES.map((p) => routePolicyKey(p.method, p.path)),
  );
}

/**
 * Convert a concrete frontend URL pattern (e.g. /api/v1/servers/:serverId)
 * into a regex, then check all policy paths for a match.
 *
 * This handles cases where the frontend param name differs from backend
 * (e.g. frontend uses :serverId but backend uses :id for the same route).
 */
function findMatchingPolicyKey(
  method: HttpMethod,
  urlPattern: string,
  policyKeys: Set<string>,
): string | null {
  // Direct match first
  const directKey = routePolicyKey(method as RouteMethod, urlPattern);
  if (policyKeys.has(directKey)) return directKey;

  // Fuzzy match: normalize params to a regex
  // /api/v1/servers/:serverId → /api/v1/servers/[^/]+
  const urlSegments = urlPattern.split("/");
  const regexStr = urlSegments
    .map((seg) => {
      if (seg.startsWith(":")) return "[^/]+";
      return seg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("/");
  const regex = new RegExp(`^${regexStr}$`);

  for (const key of policyKeys) {
    const [keyMethod, ...pathParts] = key.split(" ");
    const keyPath = pathParts.join(" ");
    if (keyMethod !== method) continue;
    if (regex.test(keyPath)) return key;
  }

  return null;
}

// --------------------------------------------------------------------------
// Main
// --------------------------------------------------------------------------

function run(): void {
  // Gather all non-test .ts store files
  const storeFiles = fs
    .readdirSync(STORES_DIR)
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
    .map((f) => path.join(STORES_DIR, f));

  if (storeFiles.length === 0) {
    console.error("No store files found in", STORES_DIR);
    process.exit(1);
  }

  // Extract all API calls
  const allCalls: ExtractedCall[] = [];
  for (const file of storeFiles) {
    allCalls.push(...extractCallsFromFile(file));
  }

  if (allCalls.length === 0) {
    console.warn("No API calls found in store files.");
    process.exit(0);
  }

  // Deduplicate by method + urlPattern (same route from multiple call sites is one entry)
  const uniqueCalls = new Map<string, ExtractedCall>();
  for (const call of allCalls) {
    const key = `${call.method} ${call.urlPattern}`;
    if (!uniqueCalls.has(key)) {
      uniqueCalls.set(key, call);
    }
  }

  // Compare against backend policies
  const policyKeys = buildPolicyKeySet();

  const matched: Array<{ call: ExtractedCall; policyKey: string }> = [];
  const unmatched: ExtractedCall[] = [];

  for (const [, call] of uniqueCalls) {
    const policyKey = findMatchingPolicyKey(
      call.method,
      call.urlPattern,
      policyKeys,
    );
    if (policyKey) {
      matched.push({ call, policyKey });
    } else {
      unmatched.push(call);
    }
  }

  // Report results
  console.log("Frontend API Call Validation");
  console.log("=".repeat(60));
  console.log(
    `Scanned ${storeFiles.length} store files, found ${uniqueCalls.size} unique API calls.`,
  );
  console.log();

  // OK calls
  if (matched.length > 0) {
    console.log(`OK: ${matched.length} frontend calls match backend routes`);
    for (const { call, policyKey } of matched.sort((a, b) =>
      a.policyKey.localeCompare(b.policyKey),
    )) {
      const callKey = `${call.method} ${call.urlPattern}`;
      if (callKey === policyKey) {
        console.log(`  [OK] ${policyKey}  (${call.file}:${call.line})`);
      } else {
        console.log(
          `  [OK] ${callKey} -> ${policyKey}  (${call.file}:${call.line})`,
        );
      }
    }
    console.log();
  }

  // Warnings
  if (unmatched.length > 0) {
    console.log(
      `WARN: ${unmatched.length} frontend calls have no matching backend route`,
    );
    for (const call of unmatched.sort((a, b) =>
      a.urlPattern.localeCompare(b.urlPattern),
    )) {
      console.log(
        `  [WARN] ${call.method} ${call.urlPattern}  (${call.file}:${call.line})`,
      );
    }
    console.log();
  }

  // Summary
  console.log("Summary");
  console.log("-".repeat(40));
  console.log(`  Total unique calls:  ${uniqueCalls.size}`);
  console.log(`  Matched:             ${matched.length}`);
  console.log(`  Unmatched (warn):    ${unmatched.length}`);

  // Exit 0 — warnings are informational, not failures
  process.exit(0);
}

run();
