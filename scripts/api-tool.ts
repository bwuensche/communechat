#!/usr/bin/env node
/**
 * API Documentation CLI Tool for Commune.
 *
 * Introspects the gateway codebase (routes, Zod schemas, shared types,
 * WebSocket events) and produces documentation + machine-readable manifests.
 *
 * Usage:
 *   bun run scripts/api-tool.ts list              # Compact endpoint listing
 *   bun run scripts/api-tool.ts show "POST /servers"  # Detailed endpoint info
 *   bun run scripts/api-tool.ts ws                # WebSocket events
 *   bun run scripts/api-tool.ts context channels  # Domain context pack
 *   bun run scripts/api-tool.ts json              # JSON manifest
 *   bun run scripts/api-tool.ts html              # HTML documentation
 */

import * as fs from "node:fs";
import * as path from "node:path";
import ts from "typescript";
import { zodToJsonSchema, type JsonSchema7Type } from "zod-to-json-schema";

import {
  ROUTE_SECURITY_POLICIES,
  ROUTE_SECURITY_POLICY_MAP,
  routePolicyKey,
  type RouteSecurityPolicy,
} from "../apps/gateway/src/routes/route-security";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface SchemaField {
  name: string;
  type: string;
  required: boolean;
  constraints: string[];
  description?: string;
}

interface RouteSchema {
  location: "json" | "query" | "param";
  schemaName: string;
  fields: SchemaField[];
}

interface DiscoveredRoute {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "OPTIONS";
  path: string;
  source: string;
  schemas: RouteSchema[];
  policy?: RouteSecurityPolicy;
  responseType?: string;
  group: string;
  description?: string;
}

interface WSEvent {
  name: string;
  direction: "client-to-server" | "server-to-client";
  payloadType: string;
  fields: SchemaField[];
  description?: string;
}

interface ApiManifest {
  generatedAt: string;
  routes: DiscoveredRoute[];
  wsEvents: WSEvent[];
  stats: {
    totalRoutes: number;
    totalWsEvents: number;
    routesByGroup: Record<string, number>;
    routesByMethod: Record<string, number>;
    publicRoutes: number;
    authenticatedRoutes: number;
    serviceRoutes: number;
  };
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const ROOT = path.resolve(__dirname, "..");
const GATEWAY_INDEX = path.join(ROOT, "apps/gateway/src/index.ts");
const VALIDATION_PATH = path.join(ROOT, "packages/utils/src/validation.ts");
const WS_VALIDATION_PATH = path.join(
  ROOT,
  "apps/gateway/src/ws/ws-validation.ts",
);
const EVENTS_PATH = path.join(ROOT, "packages/types/src/events/index.ts");
const API_TYPES_PATH = path.join(ROOT, "packages/types/src/api/index.ts");
const ENTITIES_PATH = path.join(ROOT, "packages/types/src/entities/index.ts");

const HTTP_METHODS = new Set([
  "get",
  "post",
  "put",
  "patch",
  "delete",
  "options",
]);

// ---------------------------------------------------------------------------
// Path utilities (from validate-route-security.ts)
// ---------------------------------------------------------------------------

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
  if (normalizedBase === "/") return normalizedChild;
  if (normalizedChild === "/") return normalizedBase;
  return normalizePath(
    `${normalizedBase}/${normalizedChild.replace(/^\//, "")}`,
  );
}

// ---------------------------------------------------------------------------
// AST helpers
// ---------------------------------------------------------------------------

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
  function walk(node: ts.Node): void {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      ts.isNewExpression(node.initializer) &&
      ts.isIdentifier(node.initializer.expression) &&
      node.initializer.expression.text === "Hono"
    ) {
      instances.add(node.name.text);
    }
    ts.forEachChild(node, walk);
  }
  walk(sourceFile);
  return instances;
}

// ---------------------------------------------------------------------------
// Schema introspection via zod-to-json-schema
// ---------------------------------------------------------------------------

function jsonSchemaToFields(jsonSchema: Record<string, any>): SchemaField[] {
  const fields: SchemaField[] = [];
  const properties = jsonSchema.properties || {};
  const required = new Set(jsonSchema.required || []);

  for (const [name, prop] of Object.entries(properties) as [
    string,
    Record<string, any>,
  ][]) {
    const constraints: string[] = [];
    let type = resolveJsonSchemaType(prop);

    if (prop.minLength !== undefined) constraints.push(`min:${prop.minLength}`);
    if (prop.maxLength !== undefined) constraints.push(`max:${prop.maxLength}`);
    if (prop.minimum !== undefined) constraints.push(`min:${prop.minimum}`);
    if (prop.maximum !== undefined) constraints.push(`max:${prop.maximum}`);
    if (prop.pattern) constraints.push(`regex:/${prop.pattern}/`);
    if (prop.format) constraints.push(prop.format);
    if (prop.enum) {
      type = prop.enum.map((v: any) => `"${v}"`).join(" | ");
    }
    if (prop.default !== undefined)
      constraints.push(`default:${JSON.stringify(prop.default)}`);

    // Handle anyOf (optional/nullable)
    if (prop.anyOf) {
      const nonNull = prop.anyOf.filter(
        (s: any) => s.type !== "null" && s.not === undefined,
      );
      if (nonNull.length === 1) {
        type = resolveJsonSchemaType(nonNull[0]);
        // Apply constraints from inner schema
        const inner = nonNull[0];
        if (inner.minLength !== undefined)
          constraints.push(`min:${inner.minLength}`);
        if (inner.maxLength !== undefined)
          constraints.push(`max:${inner.maxLength}`);
        if (inner.pattern) constraints.push(`regex:/${inner.pattern}/`);
        if (inner.format) constraints.push(inner.format);
      }
      if (prop.anyOf.some((s: any) => s.type === "null")) {
        constraints.push("nullable");
      }
    }

    fields.push({
      name,
      type,
      required: required.has(name),
      constraints,
    });
  }

  return fields;
}

function resolveJsonSchemaType(schema: Record<string, any>): string {
  if (schema.enum) {
    return schema.enum.map((v: any) => `"${v}"`).join(" | ");
  }
  if (schema.type === "array") {
    const itemType = schema.items
      ? resolveJsonSchemaType(schema.items)
      : "unknown";
    return `${itemType}[]`;
  }
  if (schema.type === "object") {
    if (schema.properties) return "object";
    if (schema.additionalProperties) return "Record<string, unknown>";
    return "object";
  }
  if (schema.type) return String(schema.type);
  if (schema.anyOf) {
    return schema.anyOf
      .map((s: Record<string, any>) => resolveJsonSchemaType(s))
      .join(" | ");
  }
  if (schema.const !== undefined) return `"${schema.const}"`;
  return "unknown";
}

// Load and introspect all Zod schemas from validation.ts and ws-validation.ts
async function loadSchemas(): Promise<Map<string, SchemaField[]>> {
  const map = new Map<string, SchemaField[]>();

  // Import validation schemas
  try {
    const validationModule = await import(VALIDATION_PATH);
    for (const [exportName, value] of Object.entries(validationModule)) {
      if (
        exportName.endsWith("Schema") &&
        value &&
        typeof value === "object" &&
        "_def" in (value as any)
      ) {
        try {
          const jsonSchema = zodToJsonSchema(value as any, {
            target: "jsonSchema7",
          }) as Record<string, any>;
          const fields = jsonSchemaToFields(jsonSchema);
          map.set(exportName, fields);
        } catch {
          // Skip schemas that can't be converted (e.g., transforms)
        }
      }
    }
  } catch (e) {
    console.error("Warning: Could not load validation schemas:", e);
  }

  // Import WS validation schemas
  try {
    const wsModule = await import(WS_VALIDATION_PATH);
    for (const [exportName, value] of Object.entries(wsModule)) {
      if (
        exportName.endsWith("Schema") &&
        value &&
        typeof value === "object" &&
        "_def" in (value as any)
      ) {
        try {
          const jsonSchema = zodToJsonSchema(value as any, {
            target: "jsonSchema7",
          }) as Record<string, any>;
          const fields = jsonSchemaToFields(jsonSchema);
          map.set(exportName, fields);
        } catch {
          // Skip schemas that can't be converted
        }
      }
    }
  } catch (e) {
    console.error("Warning: Could not load WS validation schemas:", e);
  }

  return map;
}

// ---------------------------------------------------------------------------
// Route discovery (extended from validate-route-security.ts)
// ---------------------------------------------------------------------------

interface RawRoute {
  objectName: string;
  method: DiscoveredRoute["method"];
  path: string;
  hasInlineSecurity: boolean;
  schemas: Array<{ location: "json" | "query" | "param"; schemaName: string }>;
  description?: string;
}

const SECURE_MIDDLEWARE_NAMES = new Set([
  "authMiddleware",
  "globalAdminMiddleware",
  "internalAuthMiddleware",
]);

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

function extractZValidatorInfo(
  args: ts.NodeArray<ts.Expression>,
  sourceFile: ts.SourceFile,
): Array<{ location: "json" | "query" | "param"; schemaName: string }> {
  const schemas: Array<{
    location: "json" | "query" | "param";
    schemaName: string;
  }> = [];

  for (const arg of args) {
    if (!ts.isCallExpression(arg)) continue;
    const expr = arg.expression;
    if (!ts.isIdentifier(expr) || expr.text !== "zValidator") continue;

    const validatorArgs = arg.arguments;
    if (validatorArgs.length < 2) continue;

    const locationArg = validatorArgs[0];
    if (!ts.isStringLiteral(locationArg)) continue;
    const location = locationArg.text;
    if (location !== "json" && location !== "query" && location !== "param")
      continue;

    const schemaArg = validatorArgs[1];
    let schemaName: string;
    if (ts.isIdentifier(schemaArg)) {
      schemaName = schemaArg.text;
    } else {
      // Inline schema — use the text representation
      schemaName = schemaArg.getText(sourceFile).slice(0, 60);
    }

    schemas.push({ location, schemaName });
  }

  return schemas;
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
 * Extract the JSDoc description from a node's leading comment.
 * stripping @tags and leaving only the description.
 */
function extractJsDocDescription(
  node: ts.Node,
  sourceFile: ts.SourceFile,
): string | undefined {
  // Walk up to the ExpressionStatement containing this call
  let stmt: ts.Node = node;
  while (stmt && !ts.isExpressionStatement(stmt)) {
    stmt = stmt.parent;
  }
  if (!stmt) return undefined;

  const sourceText = sourceFile.getFullText();
  const commentRanges = ts.getLeadingCommentRanges(
    sourceText,
    stmt.getFullStart(),
  );
  if (!commentRanges) return undefined;

  // Find the last JSDoc comment (closest to the node)
  for (let i = commentRanges.length - 1; i >= 0; i--) {
    const range = commentRanges[i];
    if (range.kind !== ts.SyntaxKind.MultiLineCommentTrivia) continue;
    const text = sourceText.slice(range.pos, range.end);
    if (!text.startsWith("/**")) continue;

    // Parse JSDoc content: strip /** */, strip leading * on each line
    const lines = text
      .replace(/^\/\*\*\s*/, "")
      .replace(/\s*\*\/$/, "")
      .split("\n")
      .map((line) => line.replace(/^\s*\*\s?/, "").trim())
      .filter((line) => !line.startsWith("@")); // Remove @param, @returns, @throws lines

    const description = lines.join(" ").trim();
    return description || undefined;
  }

  return undefined;
}

function discoverRoutesFromModule(routeModulePath: string): {
  routes: RawRoute[];
  useRules: Map<string, string[]>;
} {
  const sourceFile = parseSourceFile(routeModulePath);
  const honoInstances = collectHonoInstances(sourceFile);
  const useRules = new Map<string, string[]>();
  const routes: RawRoute[] = [];

  function walk(node: ts.Node): void {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression)
    ) {
      const objectExpr = node.expression.expression;
      const methodName = node.expression.name.text;
      const args = node.arguments;

      if (ts.isIdentifier(objectExpr) && honoInstances.has(objectExpr.text)) {
        const objectName = objectExpr.text;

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

            // Extract zValidator schemas
            const schemas = extractZValidatorInfo(args, sourceFile);

            // Extract JSDoc description from leading comment
            const description = extractJsDocDescription(node, sourceFile);

            routes.push({
              objectName,
              method,
              path: firstArg.text,
              hasInlineSecurity,
              schemas,
              description,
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
      if (!moduleSpecifier.startsWith("./routes/")) continue;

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

      if (ts.isIdentifier(objectExpr) && objectExpr.text === "app") {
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
            source: path.relative(ROOT, GATEWAY_INDEX),
            schemas: [],
            group: inferGroup(normalizePath(args[0].text)),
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
    if (!modulePath || !fs.existsSync(modulePath)) continue;

    const { routes, useRules } = discoverRoutesFromModule(modulePath);
    for (const route of routes) {
      const fullPath = joinPaths(mount.basePath, route.path);
      const rules = useRules.get(route.objectName) ?? [];
      const _secureByUse = rules.some((pattern) =>
        patternToRegExp(normalizePath(pattern)).test(normalizePath(route.path)),
      );

      discovered.push({
        method: route.method,
        path: fullPath,
        source: path.relative(ROOT, modulePath),
        schemas: route.schemas.map((s) => ({
          ...s,
          fields: [],
        })),
        group: inferGroup(fullPath),
        description: route.description,
      });
    }
  }

  discovered.push(...appDirectRoutes);

  // Deduplicate
  const deduped: DiscoveredRoute[] = [];
  const seen = new Set<string>();
  for (const route of discovered.sort(
    (a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method),
  )) {
    const key = routePolicyKey(route.method, route.path);
    if (seen.has(key)) continue;
    seen.add(key);

    // Attach security policy
    route.policy = ROUTE_SECURITY_POLICY_MAP.get(key);
    deduped.push(route);
  }

  return deduped;
}

// ---------------------------------------------------------------------------
// Group inference
// ---------------------------------------------------------------------------

const GROUP_PATTERNS: Array<[RegExp, string]> = [
  [/^\/health$/, "Health"],
  [/^\/api\/v1$/, "Root"],
  [/^\/api\/v1\/auth/, "Auth"],
  [/^\/api\/v1\/admin/, "Admin"],
  [/^\/api\/v1\/servers/, "Servers"],
  [/^\/api\/v1\/invites/, "Invites"],
  [/^\/api\/v1\/channels/, "Channels"],
  [/^\/api\/v1\/categories/, "Categories"],
  [/^\/api\/v1\/messages/, "Messages"],
  [/^\/api\/v1\/threads/, "Threads"],
  [/^\/api\/v1\/pins/, "Pins"],
  [/^\/api\/v1\/roles/, "Roles"],
  [/^\/api\/v1\/dm/, "Direct Messages"],
  [/^\/api\/v1\/voice/, "Voice"],
  [/^\/api\/v1\/files/, "Files"],
  [/^\/api\/v1\/users/, "Users"],
  [/^\/api\/v1\/feedback/, "Feedback"],
  [/^\/api\/v1\/bots/, "Bots"],
  [/^\/api\/v1\/agents/, "Agents"],
  [/^\/api\/v1\/tokens/, "Tokens"],
  [/^\/api\/v1\/artifacts/, "Artifacts"],
  [/^\/api\/v1\/sounds/, "Soundboard"],
  [/^\/api\/v1\/permissions/, "Permissions"],
  [/^\/api\/v1\/audit/, "Audit"],
  [/^\/api\/v1\/internal/, "Internal"],
  [/^\/api\/v1\/webhooks/, "Webhooks"],
  [/^\/api\/v1\/search/, "Search"],
];

function inferGroup(routePath: string): string {
  for (const [pattern, group] of GROUP_PATTERNS) {
    if (pattern.test(routePath)) return group;
  }
  return "Other";
}

// ---------------------------------------------------------------------------
// WebSocket event extraction
// ---------------------------------------------------------------------------

function extractWSEvents(): WSEvent[] {
  const events: WSEvent[] = [];

  // Parse events/index.ts for ClientToServerEvents and ServerToClientEvents
  if (!fs.existsSync(EVENTS_PATH)) return events;

  const sourceFile = parseSourceFile(EVENTS_PATH);

  for (const stmt of sourceFile.statements) {
    if (!ts.isInterfaceDeclaration(stmt)) continue;

    const name = stmt.name.text;
    let direction: "client-to-server" | "server-to-client" | null = null;

    if (name === "ClientToServerEvents") {
      direction = "client-to-server";
    } else if (name === "ServerToClientEvents") {
      direction = "server-to-client";
    }

    if (!direction) continue;

    for (const member of stmt.members) {
      if (!ts.isPropertySignature(member)) continue;

      let eventName: string;
      if (ts.isStringLiteral(member.name)) {
        eventName = member.name.text;
      } else if (ts.isIdentifier(member.name)) {
        eventName = member.name.text;
      } else {
        continue;
      }

      let payloadType = "unknown";
      if (member.type) {
        payloadType = member.type.getText(sourceFile);
      }

      // Extract JSDoc from member's leading comments
      let description: string | undefined;
      const sourceText = sourceFile.getFullText();
      const commentRanges = ts.getLeadingCommentRanges(
        sourceText,
        member.getFullStart(),
      );
      if (commentRanges) {
        for (let i = commentRanges.length - 1; i >= 0; i--) {
          const range = commentRanges[i];
          const commentText = sourceText.slice(range.pos, range.end);
          if (commentText.startsWith("/**")) {
            description =
              commentText
                .replace(/^\/\*\*\s*/, "")
                .replace(/\s*\*\/$/, "")
                .split("\n")
                .map((line) => line.replace(/^\s*\*\s?/, "").trim())
                .filter((line) => !line.startsWith("@"))
                .join(" ")
                .trim() || undefined;
            break;
          }
        }
      }

      events.push({
        name: eventName,
        direction,
        payloadType,
        fields: [],
        description,
      });
    }
  }

  return events;
}

// Extract payload fields from event payload interfaces
function extractEventPayloadFields(
  sourceFile: ts.SourceFile,
): Map<string, SchemaField[]> {
  const map = new Map<string, SchemaField[]>();

  for (const stmt of sourceFile.statements) {
    if (!ts.isInterfaceDeclaration(stmt)) continue;

    const fields: SchemaField[] = [];
    for (const member of stmt.members) {
      if (!ts.isPropertySignature(member)) continue;

      let fieldName: string;
      if (ts.isIdentifier(member.name)) {
        fieldName = member.name.text;
      } else if (ts.isStringLiteral(member.name)) {
        fieldName = member.name.text;
      } else {
        continue;
      }

      const isOptional = !!member.questionToken;
      let fieldType = "unknown";
      if (member.type) {
        fieldType = member.type.getText(sourceFile);
      }

      fields.push({
        name: fieldName,
        type: fieldType,
        required: !isOptional,
        constraints: [],
      });
    }

    if (fields.length > 0) {
      map.set(stmt.name.text, fields);
    }
  }

  return map;
}

// ---------------------------------------------------------------------------
// Type extraction
// ---------------------------------------------------------------------------

function extractTypeInterfaces(filePath: string): Map<string, SchemaField[]> {
  if (!fs.existsSync(filePath)) return new Map();
  const sourceFile = parseSourceFile(filePath);
  return extractEventPayloadFields(sourceFile);
}

// ---------------------------------------------------------------------------
// Response type matching
// ---------------------------------------------------------------------------

function matchResponseType(
  method: string,
  routePath: string,
  apiTypes: Map<string, SchemaField[]>,
  entityTypes: Map<string, SchemaField[]>,
): string | undefined {
  // Heuristic matching based on common conventions
  const segments = routePath.split("/").filter(Boolean);
  const lastSegment = segments[segments.length - 1];
  const isParamSegment = lastSegment?.startsWith(":");

  // Special cases
  if (routePath === "/api/v1/auth/login") return "AuthResponse";
  if (routePath === "/api/v1/auth/register") return "{message: string}";
  if (routePath === "/api/v1/auth/refresh") return "TokenPair";
  if (routePath === "/api/v1/auth/logout") return "{message: string}";

  if (method === "GET" && routePath === "/api/v1/servers") return "Server[]";
  if (method === "POST" && routePath === "/api/v1/servers")
    return "CreateServerResponse";
  if (method === "GET" && routePath === "/api/v1/servers/:id")
    return "ServerResponse";
  if (method === "DELETE") return "{message: string}";

  // Try known API type names
  const resourceName = isParamSegment
    ? segments[segments.length - 2]
    : lastSegment;

  if (!resourceName) return undefined;

  // Singularize simple plurals
  const singular = resourceName.endsWith("s")
    ? resourceName.slice(0, -1)
    : resourceName;
  const capitalized = singular.charAt(0).toUpperCase() + singular.slice(1);

  if (method === "GET" && !isParamSegment) {
    // List endpoint
    if (entityTypes.has(capitalized)) return `${capitalized}[]`;
  }
  if (method === "GET" && isParamSegment) {
    if (entityTypes.has(capitalized)) return capitalized;
  }

  return undefined;
}

// ---------------------------------------------------------------------------
// Manifest generation
// ---------------------------------------------------------------------------

async function generateManifest(): Promise<ApiManifest> {
  const schemas = await loadSchemas();
  const routes = discoverGatewayRoutes();
  const wsEvents = extractWSEvents();
  const apiTypes = extractTypeInterfaces(API_TYPES_PATH);
  const entityTypes = extractTypeInterfaces(ENTITIES_PATH);

  // Enrich events with payload fields
  if (fs.existsSync(EVENTS_PATH)) {
    const eventsSource = parseSourceFile(EVENTS_PATH);
    const payloadFieldMap = extractEventPayloadFields(eventsSource);

    for (const event of wsEvents) {
      const fields = payloadFieldMap.get(event.payloadType);
      if (fields) {
        event.fields = fields;
      }
    }
  }

  // Enrich WS events with Zod schema fields where available
  // Map WS event names to schema names
  const wsSchemaMap: Record<string, string> = {
    "message:send": "messageSendSchema",
    "message:edit": "messageEditSchema",
    "message:delete": "messageDeleteSchema",
    "typing:start": "typingSchema",
    "typing:stop": "typingSchema",
    "presence:update": "presenceUpdateSchema",
    "thread:create": "threadCreateSchema",
    "thread:reply": "threadReplySchema",
    "dm:send": "dmSendSchema",
    "dm:edit": "dmEditSchema",
    "dm:delete": "dmDeleteSchema",
    "dm:typing": "dmTypingSchema",
    "dm:reaction:add": "dmReactionAddSchema",
    "dm:reaction:remove": "dmReactionRemoveSchema",
    "stream:start": "streamStartSchema",
    "stream:end": "streamEndSchema",
    "stream:join": "streamJoinSchema",
    "stream:leave": "streamLeaveSchema",
    "stream:chat": "streamChatWsSchema",
    "effect:trigger": "effectTriggerSchema",
    "component:interaction": "componentInteractionSchema",
  };

  for (const event of wsEvents) {
    if (event.direction === "client-to-server") {
      const schemaName = wsSchemaMap[event.name];
      if (schemaName && schemas.has(schemaName)) {
        const schemaFields = schemas.get(schemaName)!;
        // Use Zod-derived fields (more precise) if available
        event.fields = schemaFields.filter((f) => f.name !== "type");
      }
    }
  }

  // Enrich routes with schema fields and response types
  for (const route of routes) {
    for (const schema of route.schemas) {
      const fields = schemas.get(schema.schemaName);
      if (fields) {
        schema.fields = fields;
      }
    }

    route.responseType = matchResponseType(
      route.method,
      route.path,
      apiTypes,
      entityTypes,
    );
  }

  // Compute stats
  const routesByGroup: Record<string, number> = {};
  const routesByMethod: Record<string, number> = {};
  let publicRoutes = 0;
  let authenticatedRoutes = 0;
  let serviceRoutes = 0;

  for (const route of routes) {
    routesByGroup[route.group] = (routesByGroup[route.group] || 0) + 1;
    routesByMethod[route.method] = (routesByMethod[route.method] || 0) + 1;
    if (route.policy) {
      if (route.policy.visibility === "public") publicRoutes++;
      else if (route.policy.visibility === "authenticated")
        authenticatedRoutes++;
      else if (route.policy.visibility === "service") serviceRoutes++;
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    routes,
    wsEvents,
    stats: {
      totalRoutes: routes.length,
      totalWsEvents: wsEvents.length,
      routesByGroup,
      routesByMethod,
      publicRoutes,
      authenticatedRoutes,
      serviceRoutes,
    },
  };
}

// ---------------------------------------------------------------------------
// Formatters
// ---------------------------------------------------------------------------

function formatList(manifest: ApiManifest): string {
  const lines: string[] = [];
  lines.push(`REST API — ${manifest.stats.totalRoutes} endpoints\n`);

  // Group routes
  const groups = new Map<string, DiscoveredRoute[]>();
  for (const route of manifest.routes) {
    const group = route.group;
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)!.push(route);
  }

  for (const [group, groupRoutes] of groups) {
    lines.push(group);
    for (const route of groupRoutes) {
      const method = route.method.padEnd(6);
      const path = route.path.padEnd(50);

      // Summarize schemas
      const schemaParts: string[] = [];
      for (const schema of route.schemas) {
        schemaParts.push(`${schema.location}:${schema.schemaName}`);
      }
      const schemaStr = schemaParts.length > 0 ? schemaParts.join(", ") : "—";

      const responseStr = route.responseType || "—";
      lines.push(
        `  ${method} ${path} ${schemaStr.padEnd(35)} → ${responseStr}`,
      );
      if (route.description) {
        lines.push(`         ${route.description}`);
      }
    }
    lines.push("");
  }

  return lines.join("\n");
}

function formatShow(manifest: ApiManifest, target: string): string {
  // Find matching route
  const route = manifest.routes.find((r) => {
    const key = routePolicyKey(r.method, r.path);
    return key === target || key.toLowerCase() === target.toLowerCase();
  });

  if (!route) {
    return `No route found matching "${target}"\n\nAvailable routes can be listed with: bun run scripts/api-tool.ts list`;
  }

  const lines: string[] = [];
  lines.push(`${route.method} ${route.path}`);

  if (route.description) {
    lines.push(`\n${route.description}`);
  }

  if (route.policy) {
    const p = route.policy;
    lines.push(
      `Auth: ${p.auth}, authorization: ${p.authorization}${p.requiredScopes ? ` (${p.requiredScopes.join(", ")})` : ""}`,
    );
    if (p.requiredPermissions?.length) {
      lines.push(`Permissions: ${p.requiredPermissions.join(", ")}`);
    }
    lines.push(`Visibility: ${p.visibility}`);
  }

  lines.push(`Source: ${route.source}`);

  // Path params
  const paramMatches = route.path.match(/:([a-zA-Z]+)/g);
  if (paramMatches) {
    lines.push("");
    lines.push("Params:");
    for (const param of paramMatches) {
      lines.push(`  ${param.slice(1)}: string`);
    }
  }

  // Request schemas
  for (const schema of route.schemas) {
    lines.push("");
    const locationLabel =
      schema.location === "json"
        ? "Body"
        : schema.location === "query"
          ? "Query"
          : "Params";
    lines.push(`${locationLabel} (${schema.schemaName}):`);

    if (schema.fields.length > 0) {
      for (const field of schema.fields) {
        const opt = field.required ? "" : "?";
        const constraints =
          field.constraints.length > 0
            ? `  ${field.constraints.join(" ")}`
            : "";
        lines.push(`  ${field.name}${opt}: ${field.type}${constraints}`);
      }
    } else {
      lines.push("  (schema fields not resolved)");
    }
  }

  if (route.responseType) {
    lines.push("");
    lines.push(`Response: ${route.responseType}`);
    lines.push(`  → see @commune/types`);
  }

  return lines.join("\n");
}

function formatWS(manifest: ApiManifest): string {
  const lines: string[] = [];

  const clientEvents = manifest.wsEvents.filter(
    (e) => e.direction === "client-to-server",
  );
  const serverEvents = manifest.wsEvents.filter(
    (e) => e.direction === "server-to-client",
  );

  lines.push(
    `WebSocket Events — ${clientEvents.length} client→server, ${serverEvents.length} server→client\n`,
  );

  lines.push("Client → Server");
  for (const event of clientEvents) {
    const fieldStr =
      event.fields.length > 0
        ? `{${event.fields.map((f) => `${f.name}${f.required ? "" : "?"}`).join(", ")}}`
        : event.payloadType;
    lines.push(`  ${event.name.padEnd(25)} ${fieldStr}`);
    if (event.description) {
      lines.push(`    ${event.description}`);
    }
  }

  lines.push("");
  lines.push("Server → Client");
  for (const event of serverEvents) {
    const fieldStr =
      event.fields.length > 0
        ? `{${event.fields.map((f) => `${f.name}${f.required ? "" : "?"}`).join(", ")}}`
        : event.payloadType;
    lines.push(`  ${event.name.padEnd(25)} ${fieldStr}`);
    if (event.description) {
      lines.push(`    ${event.description}`);
    }
  }

  return lines.join("\n");
}

function formatContext(manifest: ApiManifest, domain: string): string {
  const lines: string[] = [];
  const lowerDomain = domain.toLowerCase();

  lines.push(`Context pack for: ${domain}\n`);

  // Find matching routes
  const matchingRoutes = manifest.routes.filter(
    (r) =>
      r.path.toLowerCase().includes(lowerDomain) ||
      r.group.toLowerCase().includes(lowerDomain),
  );

  if (matchingRoutes.length > 0) {
    lines.push(`REST Endpoints (${matchingRoutes.length}):`);
    for (const route of matchingRoutes) {
      lines.push(`  ${route.method.padEnd(6)} ${route.path}`);
      for (const schema of route.schemas) {
        if (schema.fields.length > 0) {
          lines.push(
            `    ${schema.location}: {${schema.fields.map((f) => f.name).join(", ")}}`,
          );
        }
      }
    }
    lines.push("");
  }

  // Find matching WS events
  const matchingEvents = manifest.wsEvents.filter((e) =>
    e.name.toLowerCase().includes(lowerDomain),
  );

  if (matchingEvents.length > 0) {
    lines.push(`WebSocket Events (${matchingEvents.length}):`);
    for (const event of matchingEvents) {
      const dir = event.direction === "client-to-server" ? "C→S" : "S→C";
      lines.push(`  [${dir}] ${event.name}: ${event.payloadType}`);
      if (event.fields.length > 0) {
        for (const field of event.fields) {
          lines.push(
            `    ${field.name}${field.required ? "" : "?"}: ${field.type}`,
          );
        }
      }
    }
    lines.push("");
  }

  // Show related types
  const apiTypes = extractTypeInterfaces(API_TYPES_PATH);
  const entityTypes = extractTypeInterfaces(ENTITIES_PATH);
  const allTypes = new Map([...apiTypes, ...entityTypes]);

  const matchingTypes: string[] = [];
  for (const typeName of allTypes.keys()) {
    if (typeName.toLowerCase().includes(lowerDomain)) {
      matchingTypes.push(typeName);
    }
  }

  if (matchingTypes.length > 0) {
    lines.push(`Related Types (${matchingTypes.length}):`);
    for (const typeName of matchingTypes) {
      const fields = allTypes.get(typeName)!;
      lines.push(`  ${typeName}:`);
      for (const field of fields) {
        lines.push(
          `    ${field.name}${field.required ? "" : "?"}: ${field.type}`,
        );
      }
    }
  }

  if (
    matchingRoutes.length === 0 &&
    matchingEvents.length === 0 &&
    matchingTypes.length === 0
  ) {
    lines.push(`No routes, events, or types found matching "${domain}".`);
  }

  return lines.join("\n");
}

function formatJson(manifest: ApiManifest): string {
  return JSON.stringify(manifest, null, 2);
}

function formatHtml(manifest: ApiManifest): string {
  const escapeHtml = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  // Group routes
  const groups = new Map<string, DiscoveredRoute[]>();
  for (const route of manifest.routes) {
    if (!groups.has(route.group)) groups.set(route.group, []);
    groups.get(route.group)!.push(route);
  }

  const methodColors: Record<string, string> = {
    GET: "#61affe",
    POST: "#49cc90",
    PUT: "#fca130",
    PATCH: "#50e3c2",
    DELETE: "#f93e3e",
    OPTIONS: "#0d5aa7",
  };

  let routeRows = "";
  for (const [group, groupRoutes] of groups) {
    routeRows += `<tr class="group-header"><td colspan="6">${escapeHtml(group)}</td></tr>\n`;
    for (const route of groupRoutes) {
      const color = methodColors[route.method] || "#666";
      const vis = route.policy?.visibility || "unknown";
      const visClass = `vis-${vis}`;

      let schemaDetail = "";
      for (const schema of route.schemas) {
        if (schema.fields.length > 0) {
          schemaDetail += `<div class="schema-block"><strong>${schema.location}:</strong> ${schema.schemaName}<ul>`;
          for (const field of schema.fields) {
            const opt = field.required ? "" : "?";
            const constraints =
              field.constraints.length > 0
                ? ` <span class="constraints">${escapeHtml(field.constraints.join(" "))}</span>`
                : "";
            schemaDetail += `<li><code>${escapeHtml(field.name)}${opt}</code>: ${escapeHtml(field.type)}${constraints}</li>`;
          }
          schemaDetail += "</ul></div>";
        }
      }

      const descHtml = route.description
        ? `<span class="description">${escapeHtml(route.description)}</span>`
        : "";

      routeRows += `<tr>
        <td><span class="method" style="background:${color}">${route.method}</span></td>
        <td class="path">${escapeHtml(route.path)}${descHtml ? `<br>${descHtml}` : ""}</td>
        <td><span class="${visClass}">${vis}</span></td>
        <td>${schemaDetail || "—"}</td>
        <td>${route.responseType ? escapeHtml(route.responseType) : "—"}</td>
      </tr>\n`;
    }
  }

  // WS events
  const clientEvents = manifest.wsEvents.filter(
    (e) => e.direction === "client-to-server",
  );
  const serverEvents = manifest.wsEvents.filter(
    (e) => e.direction === "server-to-client",
  );

  let wsRows = "";
  wsRows +=
    '<tr class="group-header"><td colspan="3">Client → Server</td></tr>\n';
  for (const event of clientEvents) {
    const fieldsStr =
      event.fields.length > 0
        ? event.fields
            .map(
              (f) =>
                `<code>${escapeHtml(f.name)}${f.required ? "" : "?"}</code>: ${escapeHtml(f.type)}`,
            )
            .join(", ")
        : escapeHtml(event.payloadType);
    const descC = event.description
      ? `<br><span class="description">${escapeHtml(event.description)}</span>`
      : "";
    wsRows += `<tr><td><code>${escapeHtml(event.name)}</code>${descC}</td><td>C→S</td><td>${fieldsStr}</td></tr>\n`;
  }
  wsRows +=
    '<tr class="group-header"><td colspan="3">Server → Client</td></tr>\n';
  for (const event of serverEvents) {
    const fieldsStr =
      event.fields.length > 0
        ? event.fields
            .map(
              (f) =>
                `<code>${escapeHtml(f.name)}${f.required ? "" : "?"}</code>: ${escapeHtml(f.type)}`,
            )
            .join(", ")
        : escapeHtml(event.payloadType);
    const descS = event.description
      ? `<br><span class="description">${escapeHtml(event.description)}</span>`
      : "";
    wsRows += `<tr><td><code>${escapeHtml(event.name)}</code>${descS}</td><td>S→C</td><td>${fieldsStr}</td></tr>\n`;
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Commune API Reference</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #1a1a2e; color: #e0e0e0; line-height: 1.6; }
  .container { max-width: 1200px; margin: 0 auto; padding: 2rem; }
  h1 { color: #e0e0e0; margin-bottom: 0.5rem; font-size: 1.8rem; }
  h2 { color: #c0c0d0; margin: 2rem 0 1rem; font-size: 1.3rem; border-bottom: 1px solid #333; padding-bottom: 0.5rem; }
  .stats { display: flex; gap: 1rem; flex-wrap: wrap; margin: 1rem 0 2rem; }
  .stat { background: #16213e; border-radius: 8px; padding: 0.8rem 1.2rem; }
  .stat-value { font-size: 1.5rem; font-weight: bold; color: #4fc3f7; }
  .stat-label { font-size: 0.85rem; color: #888; }
  .generated { color: #666; font-size: 0.85rem; margin-bottom: 1rem; }
  table { width: 100%; border-collapse: collapse; margin: 1rem 0; }
  th { text-align: left; background: #16213e; color: #aaa; padding: 0.6rem 0.8rem; font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.05em; }
  td { padding: 0.5rem 0.8rem; border-bottom: 1px solid #222; vertical-align: top; font-size: 0.9rem; }
  tr:hover { background: #16213e40; }
  .group-header td { background: #0f3460; font-weight: bold; color: #4fc3f7; font-size: 0.95rem; }
  .method { display: inline-block; padding: 2px 8px; border-radius: 3px; color: #fff; font-weight: bold; font-size: 0.8rem; min-width: 55px; text-align: center; }
  .path { font-family: 'SF Mono', Consolas, monospace; font-size: 0.85rem; }
  .vis-public { color: #ffd54f; }
  .vis-authenticated { color: #66bb6a; }
  .vis-service { color: #ab47bc; }
  .vis-unknown { color: #888; }
  .schema-block { margin: 0.3rem 0; }
  .schema-block ul { margin: 0.2rem 0 0 1.2rem; }
  .schema-block li { font-size: 0.85rem; }
  .constraints { color: #888; font-size: 0.8rem; }
  .description { color: #999; font-size: 0.82rem; font-style: italic; display: inline-block; margin-top: 0.25rem; }
  code { background: #16213e; padding: 1px 5px; border-radius: 3px; font-family: 'SF Mono', Consolas, monospace; font-size: 0.85rem; }
  nav { background: #16213e; padding: 1rem 2rem; position: sticky; top: 0; z-index: 10; border-bottom: 1px solid #333; }
  nav a { color: #4fc3f7; text-decoration: none; margin-right: 1.5rem; font-size: 0.9rem; }
  nav a:hover { text-decoration: underline; }
</style>
</head>
<body>
<nav>
  <a href="#rest">REST Endpoints</a>
  <a href="#websocket">WebSocket Events</a>
  <a href="#stats">Statistics</a>
</nav>
<div class="container">
  <h1>Commune API Reference</h1>
  <p class="generated">Generated: ${manifest.generatedAt}</p>

  <div class="stats" id="stats">
    <div class="stat"><div class="stat-value">${manifest.stats.totalRoutes}</div><div class="stat-label">REST Endpoints</div></div>
    <div class="stat"><div class="stat-value">${manifest.stats.totalWsEvents}</div><div class="stat-label">WebSocket Events</div></div>
    <div class="stat"><div class="stat-value">${manifest.stats.publicRoutes}</div><div class="stat-label">Public</div></div>
    <div class="stat"><div class="stat-value">${manifest.stats.authenticatedRoutes}</div><div class="stat-label">Authenticated</div></div>
    <div class="stat"><div class="stat-value">${manifest.stats.serviceRoutes}</div><div class="stat-label">Service</div></div>
  </div>

  <h2 id="rest">REST Endpoints</h2>
  <table>
    <thead><tr><th>Method</th><th>Path</th><th>Visibility</th><th>Request Schema</th><th>Response</th></tr></thead>
    <tbody>${routeRows}</tbody>
  </table>

  <h2 id="websocket">WebSocket Events</h2>
  <table>
    <thead><tr><th>Event</th><th>Direction</th><th>Payload</th></tr></thead>
    <tbody>${wsRows}</tbody>
  </table>
</div>
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

async function main() {
  const args = process.argv.slice(2);
  const command = args[0] || "list";

  const manifest = await generateManifest();

  switch (command) {
    case "list":
      console.log(formatList(manifest));
      break;

    case "show": {
      const target = args.slice(1).join(" ");
      if (!target) {
        console.error('Usage: bun run scripts/api-tool.ts show "METHOD /path"');
        process.exit(1);
      }
      console.log(formatShow(manifest, target));
      break;
    }

    case "ws":
      console.log(formatWS(manifest));
      break;

    case "context": {
      const domain = args[1];
      if (!domain) {
        console.error("Usage: bun run scripts/api-tool.ts context <domain>");
        process.exit(1);
      }
      console.log(formatContext(manifest, domain));
      break;
    }

    case "json":
      console.log(formatJson(manifest));
      break;

    case "html":
      console.log(formatHtml(manifest));
      break;

    default:
      console.error(`Unknown command: ${command}`);
      console.error("Available commands: list, show, ws, context, json, html");
      process.exit(1);
  }
}

// Export for programmatic use (e.g., gateway dev endpoint)
export { generateManifest, formatHtml, formatJson };
export type { ApiManifest };

main().catch((err) => {
  console.error("Error:", err);
  process.exit(1);
});
