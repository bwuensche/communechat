#!/usr/bin/env node
/**
 * Route security contract validator for gateway API.
 *
 * Validates:
 * 1) Every mounted route has a policy entry.
 * 2) Every policy entry maps to a mounted route.
 * 3) Public/service/authenticated policy contracts are structurally valid.
 * 4) Auth-protected routes are not accidentally marked public.
 * 5) Mutating server/channel/global routes declare permission or ownership authorization.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import ts from "typescript";

import {
  ROUTE_SECURITY_POLICIES,
  ROUTE_SECURITY_POLICY_MAP,
  routePolicyKey,
  type RouteScope,
} from "../apps/gateway/src/platform/route-security";

type DiscoveredRoute = {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "OPTIONS";
  path: string;
  secure: boolean;
  source: string;
};

const ROOT = path.resolve(__dirname, "..");
const GATEWAY_INDEX = path.join(ROOT, "apps/gateway/src/index.ts");

const HTTP_METHODS = new Set([
  "get",
  "post",
  "put",
  "patch",
  "delete",
  "options",
]);
const SECURE_MIDDLEWARE_NAMES = new Set([
  "authMiddleware",
  "globalAdminMiddleware",
  "internalAuthMiddleware",
]);

function normalizePath(input: string): string {
  const withLeading = input.startsWith("/") ? input : `/${input}`;
  const collapsed = withLeading.replace(/\/+/g, "/");
  if (collapsed.length > 1 && collapsed.endsWith("/")) {
    return collapsed.slice(0, -1);
  }
  return collapsed;
}

function joinPaths(base: string, child: string): string {
  const normalizedBase = normalizePath(base);
  const normalizedChild = normalizePath(child);
  if (normalizedBase === "/") {
    return normalizedChild;
  }
  if (normalizedChild === "/") {
    return normalizedBase;
  }
  return normalizePath(
    `${normalizedBase}/${normalizedChild.replace(/^\//, "")}`,
  );
}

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

function collectHonoInstances(sourceFile: ts.SourceFile): Set<string> {
  const instances = new Set<string>();

  function isHonoChain(expr: ts.Expression): boolean {
    if (
      ts.isNewExpression(expr) &&
      ts.isIdentifier(expr.expression) &&
      expr.expression.text === "Hono"
    ) {
      return true;
    }
    // Chained calls: new Hono().use(...).get(...)
    if (
      ts.isCallExpression(expr) &&
      ts.isPropertyAccessExpression(expr.expression)
    ) {
      return isHonoChain(expr.expression.expression);
    }
    return false;
  }

  function walk(node: ts.Node): void {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      isHonoChain(node.initializer)
    ) {
      instances.add(node.name.text);
    }

    ts.forEachChild(node, walk);
  }

  walk(sourceFile);
  return instances;
}

function argContainsSecureMiddleware(
  arg: ts.Expression,
  sourceFile: ts.SourceFile,
): boolean {
  const text = arg.getText(sourceFile);
  for (const name of SECURE_MIDDLEWARE_NAMES) {
    if (
      text === name ||
      text.startsWith(`${name}(`) ||
      text.includes(`${name},`) ||
      text.includes(`, ${name}`)
    ) {
      return true;
    }
  }
  return false;
}

function patternToRegExp(pattern: string): RegExp {
  let regex = "^";

  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index];
    if (char === "*") {
      regex += ".*";
      continue;
    }

    if (char === ":") {
      let lookahead = index + 1;
      while (
        lookahead < pattern.length &&
        /[A-Za-z0-9_]/.test(pattern[lookahead])
      ) {
        lookahead += 1;
      }

      if (lookahead > index + 1) {
        regex += "[^/]+";
        index = lookahead - 1;
        continue;
      }
    }

    if (/[.*+?^${}()|[\]\\]/.test(char)) {
      regex += `\\${char}`;
    } else {
      regex += char;
    }
  }

  regex += "$";
  return new RegExp(regex);
}

/**
 * Trace a chained expression (e.g., honoVar.use(...).get(...))
 * back to the Hono instance variable name, or null if not found.
 */
function resolveHonoName(
  node: ts.Expression,
  honoInstances: Set<string>,
): string | null {
  if (ts.isIdentifier(node) && honoInstances.has(node.text)) {
    return node.text;
  }
  // new Hono() directly (for inline chains like `const x = new Hono().get(...)`)
  if (
    ts.isNewExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === "Hono"
  ) {
    // Find the variable name from the parent declaration
    return "__anonymous__";
  }
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression)
  ) {
    return resolveHonoName(node.expression.expression, honoInstances);
  }
  if (ts.isPropertyAccessExpression(node)) {
    return resolveHonoName(node.expression, honoInstances);
  }
  return null;
}

function discoverRoutesFromModule(routeModulePath: string): {
  routes: Array<{
    objectName: string;
    method: DiscoveredRoute["method"];
    path: string;
    hasInlineSecurity: boolean;
  }>;
  useRules: Map<string, string[]>;
} {
  const sourceFile = parseSourceFile(routeModulePath);
  const honoInstances = collectHonoInstances(sourceFile);
  const useRules = new Map<string, string[]>();
  const routes: Array<{
    objectName: string;
    method: DiscoveredRoute["method"];
    path: string;
    hasInlineSecurity: boolean;
  }> = [];

  function walk(node: ts.Node): void {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression)
    ) {
      const objectExpr = node.expression.expression;
      const methodName = node.expression.name.text;
      const args = node.arguments;

      const honoName = resolveHonoName(objectExpr, honoInstances);
      if (honoName) {
        const objectName = honoName;

        if (methodName === "use") {
          const hasSecureMiddleware = args.some(
            (arg, idx) =>
              idx > 0 && argContainsSecureMiddleware(arg, sourceFile),
          );

          if (hasSecureMiddleware) {
            let pattern = "*";
            const firstArg = args[0];
            if (
              firstArg &&
              (ts.isStringLiteral(firstArg) ||
                ts.isNoSubstitutionTemplateLiteral(firstArg))
            ) {
              pattern = firstArg.text;
            }

            const existing = useRules.get(objectName) ?? [];
            existing.push(pattern);
            useRules.set(objectName, existing);
          }
        }

        if (HTTP_METHODS.has(methodName)) {
          const firstArg = args[0];
          if (
            firstArg &&
            (ts.isStringLiteral(firstArg) ||
              ts.isNoSubstitutionTemplateLiteral(firstArg))
          ) {
            const method =
              methodName.toUpperCase() as DiscoveredRoute["method"];
            const hasInlineSecurity = args
              .slice(1)
              .some((arg) => argContainsSecureMiddleware(arg, sourceFile));
            routes.push({
              objectName,
              method,
              path: firstArg.text,
              hasInlineSecurity,
            });
          }
        }
      }
    }

    ts.forEachChild(node, walk);
  }

  walk(sourceFile);
  return { routes, useRules };
}

/**
 * Check if an expression traces back to the `app` identifier through
 * chained method calls (e.g., app.route(...).route(...).get(...)).
 */
function isAppExpression(node: ts.Expression): boolean {
  if (ts.isIdentifier(node) && node.text === "app") {
    return true;
  }
  // The app is defined as `const app = new Hono().onError(...).route(...)...`
  // so the chain root is `new Hono()`, not the `app` identifier.
  if (
    ts.isNewExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === "Hono"
  ) {
    return true;
  }
  // Handle chained calls: new Hono().onError(...).route(...)
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression)
  ) {
    return isAppExpression(node.expression.expression);
  }
  if (ts.isPropertyAccessExpression(node)) {
    return isAppExpression(node.expression);
  }
  return false;
}

function discoverGatewayRoutes(): DiscoveredRoute[] {
  const sourceFile = parseSourceFile(GATEWAY_INDEX);
  const importMap = new Map<string, string>();
  const mountPoints: Array<{ basePath: string; routerName: string }> = [];
  const appDirectRoutes: DiscoveredRoute[] = [];

  for (const stmt of sourceFile.statements) {
    if (
      ts.isImportDeclaration(stmt) &&
      stmt.importClause &&
      ts.isStringLiteral(stmt.moduleSpecifier)
    ) {
      const moduleSpecifier = stmt.moduleSpecifier.text;
      if (
        !moduleSpecifier.startsWith("./routes/") &&
        !moduleSpecifier.startsWith("./modules/") &&
        !moduleSpecifier.startsWith("./platform/")
      ) {
        continue;
      }

      const resolved = path.join(
        path.dirname(GATEWAY_INDEX),
        `${moduleSpecifier}.ts`,
      );

      if (stmt.importClause.name) {
        importMap.set(stmt.importClause.name.text, resolved);
      }

      const bindings = stmt.importClause.namedBindings;
      if (bindings && ts.isNamedImports(bindings)) {
        for (const element of bindings.elements) {
          importMap.set(element.name.text, resolved);
        }
      }
    }
  }

  function walk(node: ts.Node): void {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression)
    ) {
      const objectExpr = node.expression.expression;
      const methodName = node.expression.name.text;
      const args = node.arguments;

      if (isAppExpression(objectExpr)) {
        if (methodName === "route") {
          if (
            args.length >= 2 &&
            (ts.isStringLiteral(args[0]) ||
              ts.isNoSubstitutionTemplateLiteral(args[0])) &&
            ts.isIdentifier(args[1])
          ) {
            mountPoints.push({
              basePath: args[0].text,
              routerName: args[1].text,
            });
          }
        } else if (
          HTTP_METHODS.has(methodName) &&
          args.length >= 1 &&
          (ts.isStringLiteral(args[0]) ||
            ts.isNoSubstitutionTemplateLiteral(args[0]))
        ) {
          appDirectRoutes.push({
            method: methodName.toUpperCase() as DiscoveredRoute["method"],
            path: normalizePath(args[0].text),
            secure: false,
            source: path.relative(ROOT, GATEWAY_INDEX),
          });
        }
      }
    }

    ts.forEachChild(node, walk);
  }

  walk(sourceFile);

  const discovered: DiscoveredRoute[] = [];
  for (const mount of mountPoints) {
    const modulePath = importMap.get(mount.routerName);
    if (!modulePath || !fs.existsSync(modulePath)) {
      continue;
    }

    const { routes, useRules } = discoverRoutesFromModule(modulePath);
    for (const route of routes) {
      const rules = useRules.get(route.objectName) ?? [];
      const secureByUse = rules.some((pattern) =>
        patternToRegExp(normalizePath(pattern)).test(normalizePath(route.path)),
      );

      discovered.push({
        method: route.method,
        path: joinPaths(mount.basePath, route.path),
        secure: route.hasInlineSecurity || secureByUse,
        source: path.relative(ROOT, modulePath),
      });
    }
  }

  discovered.push(...appDirectRoutes);

  const deduped: DiscoveredRoute[] = [];
  const seen = new Set<string>();
  for (const route of discovered.sort(
    (a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method),
  )) {
    const key = routePolicyKey(route.method, route.path);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    deduped.push(route);
  }

  return deduped;
}

function isScopedForPermission(scopes: RouteScope[] | undefined): boolean {
  if (!scopes || scopes.length === 0) {
    return false;
  }
  return scopes.some(
    (scope) => scope === "global" || scope === "server" || scope === "channel",
  );
}

function validatePolicyForRoute(route: DiscoveredRoute): string[] {
  const errors: string[] = [];
  const key = routePolicyKey(route.method, route.path);
  const policy = ROUTE_SECURITY_POLICY_MAP.get(key);

  if (!policy) {
    errors.push(`Missing policy for route ${key} (${route.source})`);
    return errors;
  }

  if (route.secure && policy.visibility === "public") {
    errors.push(`${key}: route has security middleware but is marked public`);
  }

  if (!route.secure && policy.visibility === "authenticated") {
    errors.push(
      `${key}: route is not security-middleware-protected but policy is authenticated`,
    );
  }

  if (policy.visibility === "public") {
    if (policy.auth !== "none") {
      errors.push(`${key}: public route must use auth="none"`);
    }
    if (policy.authorization !== "none") {
      errors.push(`${key}: public route must use authorization="none"`);
    }
    if (!policy.rationale || policy.rationale.trim().length === 0) {
      errors.push(`${key}: public route requires a rationale`);
    }
    return errors;
  }

  if (policy.visibility === "service") {
    if (policy.authorization !== "service-token") {
      errors.push(
        `${key}: service route must use authorization="service-token"`,
      );
    }
    if (
      policy.auth !== "internal-api-key" &&
      policy.auth !== "webhook-signature"
    ) {
      errors.push(
        `${key}: service route must use internal-api-key or webhook-signature auth`,
      );
    }
    if (!policy.requiredScopes || !policy.requiredScopes.includes("internal")) {
      errors.push(
        `${key}: service route must declare requiredScopes including "internal"`,
      );
    }
    if (!policy.rationale || policy.rationale.trim().length === 0) {
      errors.push(`${key}: service route requires a rationale`);
    }
    return errors;
  }

  if (policy.auth === "none") {
    errors.push(`${key}: authenticated route cannot use auth="none"`);
  }
  if (policy.authorization === "none") {
    errors.push(`${key}: authenticated route cannot use authorization="none"`);
  }

  if (policy.authorization === "permission") {
    if (
      !policy.requiredPermissions ||
      policy.requiredPermissions.length === 0
    ) {
      errors.push(
        `${key}: permission-based route requires requiredPermissions`,
      );
    }
    if (!policy.requiredScopes || policy.requiredScopes.length === 0) {
      errors.push(`${key}: permission-based route requires requiredScopes`);
    }
  }

  if (
    policy.authorization === "membership" ||
    policy.authorization === "ownership"
  ) {
    if (!policy.requiredScopes || policy.requiredScopes.length === 0) {
      errors.push(
        `${key}: ${policy.authorization} route requires requiredScopes`,
      );
    }
    if (!policy.rationale || policy.rationale.trim().length === 0) {
      errors.push(`${key}: ${policy.authorization} route requires rationale`);
    }
  }

  if (policy.auth === "global-admin") {
    if (
      policy.authorization !== "permission" ||
      !policy.requiredPermissions ||
      !policy.requiredPermissions.includes("GLOBAL_ADMIN")
    ) {
      errors.push(
        `${key}: global-admin routes must declare GLOBAL_ADMIN permission`,
      );
    }
  }

  if (route.method !== "GET" && isScopedForPermission(policy.requiredScopes)) {
    if (
      policy.authorization !== "permission" &&
      policy.authorization !== "ownership"
    ) {
      errors.push(
        `${key}: mutating global/server/channel route must use permission or ownership authorization`,
      );
    }
  }

  return errors;
}

function run(): void {
  const discoveredRoutes = discoverGatewayRoutes();

  const errors: string[] = [];

  const duplicatePolicies =
    ROUTE_SECURITY_POLICIES.length - ROUTE_SECURITY_POLICY_MAP.size;
  if (duplicatePolicies > 0) {
    errors.push(
      `Found ${duplicatePolicies} duplicate policy key(s) in ROUTE_SECURITY_POLICIES`,
    );
  }

  for (const route of discoveredRoutes) {
    errors.push(...validatePolicyForRoute(route));
  }

  const discoveredKeys = new Set(
    discoveredRoutes.map((route) => routePolicyKey(route.method, route.path)),
  );

  for (const policy of ROUTE_SECURITY_POLICIES) {
    const key = routePolicyKey(policy.method, policy.path);
    if (!discoveredKeys.has(key)) {
      errors.push(`Policy does not match any mounted route: ${key}`);
    }
  }

  if (errors.length > 0) {
    console.error("Route security validation failed:\n");
    for (const error of errors) {
      console.error(`- ${error}`);
    }
    console.error(`\nTotal errors: ${errors.length}`);
    process.exit(1);
  }

  const visibilityCounts = {
    public: 0,
    authenticated: 0,
    service: 0,
  };

  for (const policy of ROUTE_SECURITY_POLICIES) {
    visibilityCounts[policy.visibility] += 1;
  }

  console.log(
    `Route security validation passed: ${discoveredRoutes.length} routes, ${ROUTE_SECURITY_POLICIES.length} policies`,
  );
  console.log(
    `Visibility split: public=${visibilityCounts.public}, authenticated=${visibilityCounts.authenticated}, service=${visibilityCounts.service}`,
  );
}

run();
