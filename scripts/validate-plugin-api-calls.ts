#!/usr/bin/env node
/**
 * OpenClaw Plugin API call validator.
 *
 * Scans TypeScript files in openclaw-commune/src/ to extract HTTP API calls
 * made via runtime.http.fetch() and runtime.http.upload(), then compares them
 * against ROUTE_SECURITY_POLICIES to detect drift between plugin and backend.
 *
 * Usage:
 *   node --import tsx scripts/validate-plugin-api-calls.ts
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
  urlPattern: string; // e.g. /api/v1/messages/:messageId/reactions/:emoji
  file: string; // relative path
  line: number;
}

const ROOT = path.resolve(__dirname, "..");
const PLUGIN_DIR = path.join(ROOT, "openclaw-commune/src");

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

function stripQuery(url: string): string {
  const qIdx = url.indexOf("?");
  if (qIdx !== -1) return url.slice(0, qIdx);
  return url;
}

/**
 * Normalize a template literal path to a route pattern.
 * Converts `${encodeURIComponent(messageId)}` → `:messageId`, etc.
 */
function normalizeTemplateLiteral(
  node: ts.TemplateLiteral,
  sourceFile: ts.SourceFile,
): string | null {
  if (ts.isNoSubstitutionTemplateLiteral(node)) {
    return stripQuery(node.text);
  }

  if (!ts.isTemplateExpression(node)) return null;

  let result = node.head.text;

  for (const span of node.templateSpans) {
    const exprText = span.expression.getText(sourceFile);

    // Skip conditional query string expressions like: query ? `?${query}` : ""
    // These are runtime query params, not part of the route path.
    if (/\?\s*[`"']?\?/.test(exprText) || /\?\s*`\?\$\{/.test(exprText)) {
      // Skip this span entirely — it's a query string suffix
      result += span.literal.text;
      continue;
    }

    let paramName = exprText;

    // Unwrap encodeURIComponent(...)
    const encodeMatch = paramName.match(/^encodeURIComponent\(([^)]+)\)$/);
    if (encodeMatch) {
      paramName = encodeMatch[1]!;
    }

    // Unwrap obj.field style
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
 * Extract the HTTP method from the options argument of runtime.http.fetch().
 * Looks for `{ method: "POST" }` in the third argument.
 */
function extractMethodFromOptions(
  args: ts.NodeArray<ts.Expression>,
): HttpMethod {
  // runtime.http.fetch(accountId, path, options?)
  // options is the 3rd argument (index 2)
  if (args.length < 3) return "GET";

  const optionsArg = args[2];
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
 * Resolve the path from the second argument of runtime.http.fetch/upload.
 * Also resolves local variable references by looking up their initializers.
 */
function resolvePathArg(
  arg: ts.Expression,
  sourceFile: ts.SourceFile,
  localVars: Map<string, ts.Expression>,
): string | null {
  // Template literal
  if (ts.isTemplateExpression(arg) || ts.isNoSubstitutionTemplateLiteral(arg)) {
    return normalizeTemplateLiteral(arg, sourceFile);
  }

  // Plain string literal
  if (ts.isStringLiteral(arg)) {
    return stripQuery(arg.text);
  }

  // Local variable reference — look up its initializer
  if (ts.isIdentifier(arg)) {
    const init = localVars.get(arg.text);
    if (init) {
      return resolvePathArg(init, sourceFile, localVars);
    }
  }

  return null;
}

/**
 * Extract all HTTP API calls from a single plugin source file.
 *
 * Patterns:
 *   runtime.http.fetch(accountId, "path", { method: "POST" })
 *   runtime.http.upload(accountId, "path", formData)  → always POST
 */
function extractCallsFromFile(filePath: string): ExtractedCall[] {
  const sourceFile = parseSourceFile(filePath);
  const relPath = path.relative(ROOT, filePath);
  const calls: ExtractedCall[] = [];

  // Collect local variable declarations so we can resolve variable references
  // in fetch/upload path arguments (e.g. `const path = \`...\`; fetch(id, path)`)
  const localVars = new Map<string, ts.Expression>();

  function collectLocalVars(node: ts.Node): void {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer
    ) {
      localVars.set(node.name.text, node.initializer);
    }
    ts.forEachChild(node, collectLocalVars);
  }
  collectLocalVars(sourceFile);

  function walk(node: ts.Node): void {
    if (ts.isCallExpression(node)) {
      const expr = node.expression;

      // Match: *.http.fetch(...) or *.http.upload(...)
      if (
        ts.isPropertyAccessExpression(expr) &&
        ts.isPropertyAccessExpression(expr.expression) &&
        ts.isIdentifier(expr.expression.name) &&
        expr.expression.name.text === "http"
      ) {
        const methodName = expr.name.text; // "fetch" or "upload"

        if (
          (methodName === "fetch" || methodName === "upload") &&
          node.arguments.length >= 2
        ) {
          const pathArg = node.arguments[1]!;
          const rawPath = resolvePathArg(pathArg, sourceFile, localVars);

          if (rawPath !== null) {
            let method: HttpMethod;
            if (methodName === "upload") {
              method = "POST";
            } else {
              method = extractMethodFromOptions(node.arguments);
            }

            // Prefix with /api/v1/ to match route security policies
            const cleanPath = rawPath.replace(/^\/+/, "");
            const urlPattern = `/api/v1/${cleanPath}`;

            const line =
              sourceFile.getLineAndCharacterOfPosition(
                node.getStart(sourceFile),
              ).line + 1;

            calls.push({ method, urlPattern, file: relPath, line });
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
// Matching logic (shared approach with validate-frontend-api-calls.ts)
// --------------------------------------------------------------------------

function buildPolicyKeySet(): Set<string> {
  return new Set(
    ROUTE_SECURITY_POLICIES.map((p) => routePolicyKey(p.method, p.path)),
  );
}

/**
 * Try to find a matching backend route. First tries direct match, then
 * fuzzy match (normalizing param names to wildcards).
 */
function findMatchingPolicyKey(
  method: HttpMethod,
  urlPattern: string,
  policyKeys: Set<string>,
): string | null {
  // Direct match
  const directKey = routePolicyKey(method as RouteMethod, urlPattern);
  if (policyKeys.has(directKey)) return directKey;

  // Fuzzy match: convert :params to [^/]+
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

/**
 * Find the closest route for a failed match (for "did you mean?" hints).
 * Returns the closest policy key or null.
 */
function findClosestRoute(
  urlPattern: string,
  policyKeys: Set<string>,
): string | null {
  // Tokenize the URL and find routes with the most overlapping segments
  const segments = urlPattern.split("/").filter((s) => s && !s.startsWith(":"));
  let bestMatch: string | null = null;
  let bestScore = 0;

  for (const key of policyKeys) {
    const keySegments = key.split("/").filter((s) => s && !s.startsWith(":"));
    let score = 0;
    for (const seg of segments) {
      if (keySegments.includes(seg)) score++;
    }
    if (score > bestScore) {
      bestScore = score;
      bestMatch = key;
    }
  }

  return bestScore >= 2 ? bestMatch : null;
}

// --------------------------------------------------------------------------
// Main
// --------------------------------------------------------------------------

function collectTsFiles(dir: string): string[] {
  const results: string[] = [];

  function recurse(d: string): void {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) {
        recurse(full);
      } else if (
        entry.name.endsWith(".ts") &&
        !entry.name.endsWith(".test.ts") &&
        !entry.name.endsWith(".d.ts")
      ) {
        results.push(full);
      }
    }
  }

  recurse(dir);
  return results;
}

function run(): void {
  if (!fs.existsSync(PLUGIN_DIR)) {
    console.error("Plugin directory not found:", PLUGIN_DIR);
    process.exit(1);
  }

  const sourceFiles = collectTsFiles(PLUGIN_DIR);

  if (sourceFiles.length === 0) {
    console.error("No TypeScript files found in", PLUGIN_DIR);
    process.exit(1);
  }

  // Extract all API calls
  const allCalls: ExtractedCall[] = [];
  for (const file of sourceFiles) {
    allCalls.push(...extractCallsFromFile(file));
  }

  console.log("OpenClaw Plugin API Compatibility Check");
  console.log("=".repeat(60));
  console.log(`Scanned ${sourceFiles.length} files in openclaw-commune/src/`);

  if (allCalls.length === 0) {
    console.log("No API calls found.");
    process.exit(0);
  }

  // Deduplicate by method + urlPattern
  const uniqueCalls = new Map<string, ExtractedCall>();
  for (const call of allCalls) {
    const key = `${call.method} ${call.urlPattern}`;
    if (!uniqueCalls.has(key)) {
      uniqueCalls.set(key, call);
    }
  }

  console.log(`Extracted ${uniqueCalls.size} unique API calls\n`);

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
  for (const { call, policyKey } of matched.sort((a, b) =>
    a.policyKey.localeCompare(b.policyKey),
  )) {
    const callKey = `${call.method} ${call.urlPattern}`;
    if (callKey === policyKey) {
      console.log(`  PASS  ${policyKey}  (${call.file}:${call.line})`);
    } else {
      console.log(
        `  PASS  ${callKey} → ${policyKey}  (${call.file}:${call.line})`,
      );
    }
  }

  if (unmatched.length > 0) {
    console.log();
    for (const call of unmatched.sort((a, b) =>
      a.urlPattern.localeCompare(b.urlPattern),
    )) {
      const callKey = `${call.method} ${call.urlPattern}`;
      const hint = findClosestRoute(call.urlPattern, policyKeys);
      console.log(`  FAIL  ${callKey}  (${call.file}:${call.line})`);
      if (hint) {
        console.log(`        → No matching route. Did you mean: ${hint}?`);
      } else {
        console.log(`        → No matching backend route found`);
      }
    }
  }

  // Summary
  console.log();
  console.log(`Results: ${matched.length} passed, ${unmatched.length} failed`);

  if (unmatched.length > 0) {
    process.exit(1);
  }
}

run();
