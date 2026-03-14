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
 *   bun run scripts/api-tool.ts type User         # Type details
 *   bun run scripts/api-tool.ts json              # JSON manifest
 *   bun run scripts/api-tool.ts html              # HTML documentation
 */

import * as fs from "node:fs";
import * as path from "node:path";
import ts from "typescript";
import { zodToJsonSchema } from "zod-to-json-schema";

import {
  ROUTE_SECURITY_POLICY_MAP,
  routePolicyKey,
  type RouteSecurityPolicy,
} from "../apps/gateway/src/platform/route-security";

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

interface TypeFieldDoc {
  name: string;
  type: string;
  required: boolean;
  description?: string;
  resolved?: ResolvedTypeDoc;
}

interface ResolvedTypeDoc {
  kind:
    | "object"
    | "array"
    | "union"
    | "intersection"
    | "record"
    | "primitive"
    | "reference"
    | "unknown";
  type: string;
  description?: string;
  fields?: TypeFieldDoc[];
  itemType?: ResolvedTypeDoc;
  variants?: ResolvedTypeDoc[];
}

interface RouteResponseDoc {
  statusCode?: string;
  raw: string;
  type: string;
  description?: string;
  resolved?: ResolvedTypeDoc;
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
  responses: RouteResponseDoc[];
  group: string;
  description?: string;
}

interface WSEvent {
  name: string;
  direction: "client-to-server" | "server-to-client";
  payloadType: string;
  fields: SchemaField[];
  description?: string;
  payload?: ResolvedTypeDoc;
}

interface TypeDocEntry {
  name: string;
  kind: "interface" | "type" | "enum";
  source: string;
  description?: string;
  fields: TypeFieldDoc[];
  extends: string[];
  typeText?: string;
}

interface ApiManifest {
  generatedAt: string;
  routes: DiscoveredRoute[];
  wsEvents: WSEvent[];
  types: TypeDocEntry[];
  stats: {
    totalRoutes: number;
    totalWsEvents: number;
    totalTypes: number;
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
const GATEWAY_SRC = path.join(ROOT, "apps/gateway/src");
const TYPES_SRC = path.join(ROOT, "packages/types/src");
const VALIDATION_PATH = path.join(ROOT, "packages/utils/src/validation.ts");
const WS_VALIDATION_PATH = path.join(
  ROOT,
  "apps/gateway/src/ws/ws-validation.ts",
);
const EVENTS_PATH = path.join(ROOT, "packages/types/src/events/index.ts");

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
  schemas: Array<{ location: "json" | "query" | "param"; schemaName: string }>;
  description?: string;
  responses: RouteResponseDoc[];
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

    const locationArg = validatorArgs[0]!;
    if (!ts.isStringLiteral(locationArg)) continue;
    const location = locationArg.text;
    if (location !== "json" && location !== "query" && location !== "param")
      continue;

    const schemaArg = validatorArgs[1]!;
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

interface JsDocTag {
  name: string;
  text: string;
}

interface ParsedJsDoc {
  description?: string;
  tags: JsDocTag[];
  raw: string;
}

function normalizeWhitespace(input: string): string {
  return input.replace(/\s+/g, " ").trim();
}

function splitTopLevel(input: string, delimiter: string): string[] {
  const parts: string[] = [];
  let current = "";
  let braceDepth = 0;
  let bracketDepth = 0;
  let parenDepth = 0;
  let angleDepth = 0;

  for (let idx = 0; idx < input.length; idx += 1) {
    const char = input[idx];
    if (char === "{") braceDepth += 1;
    if (char === "}") braceDepth = Math.max(0, braceDepth - 1);
    if (char === "[") bracketDepth += 1;
    if (char === "]") bracketDepth = Math.max(0, bracketDepth - 1);
    if (char === "(") parenDepth += 1;
    if (char === ")") parenDepth = Math.max(0, parenDepth - 1);
    if (char === "<") angleDepth += 1;
    if (char === ">") angleDepth = Math.max(0, angleDepth - 1);

    if (
      char === delimiter &&
      braceDepth === 0 &&
      bracketDepth === 0 &&
      parenDepth === 0 &&
      angleDepth === 0
    ) {
      parts.push(current);
      current = "";
      continue;
    }

    current += char;
  }

  parts.push(current);
  return parts;
}

function findTopLevelChar(input: string, target: string): number {
  let braceDepth = 0;
  let bracketDepth = 0;
  let parenDepth = 0;
  let angleDepth = 0;

  for (let idx = 0; idx < input.length; idx += 1) {
    const char = input[idx];
    if (char === "{") braceDepth += 1;
    if (char === "}") braceDepth = Math.max(0, braceDepth - 1);
    if (char === "[") bracketDepth += 1;
    if (char === "]") bracketDepth = Math.max(0, bracketDepth - 1);
    if (char === "(") parenDepth += 1;
    if (char === ")") parenDepth = Math.max(0, parenDepth - 1);
    if (char === "<") angleDepth += 1;
    if (char === ">") angleDepth = Math.max(0, angleDepth - 1);

    if (
      char === target &&
      braceDepth === 0 &&
      bracketDepth === 0 &&
      parenDepth === 0 &&
      angleDepth === 0
    ) {
      return idx;
    }
  }

  return -1;
}

function findTopLevelSubstring(input: string, target: string): number {
  if (!target) return -1;

  let braceDepth = 0;
  let bracketDepth = 0;
  let parenDepth = 0;
  let angleDepth = 0;

  for (let idx = 0; idx <= input.length - target.length; idx += 1) {
    const char = input[idx];
    if (char === "{") braceDepth += 1;
    if (char === "}") braceDepth = Math.max(0, braceDepth - 1);
    if (char === "[") bracketDepth += 1;
    if (char === "]") bracketDepth = Math.max(0, bracketDepth - 1);
    if (char === "(") parenDepth += 1;
    if (char === ")") parenDepth = Math.max(0, parenDepth - 1);
    if (char === "<") angleDepth += 1;
    if (char === ">") angleDepth = Math.max(0, angleDepth - 1);

    if (
      braceDepth === 0 &&
      bracketDepth === 0 &&
      parenDepth === 0 &&
      angleDepth === 0 &&
      input.slice(idx, idx + target.length) === target
    ) {
      return idx;
    }
  }

  return -1;
}

function parseJsDocComment(commentText: string): ParsedJsDoc {
  const content = commentText
    .replace(/^\/\*\*\s*/, "")
    .replace(/\s*\*\/$/, "")
    .split("\n")
    .map((line) => line.replace(/^\s*\*\s?/, ""));

  const descriptionLines: string[] = [];
  const tags: JsDocTag[] = [];
  let activeTag: JsDocTag | null = null;

  for (const rawLine of content) {
    const line = rawLine.trim();
    if (!line) {
      if (!activeTag) descriptionLines.push("");
      continue;
    }

    if (line.startsWith("@")) {
      const spaceIdx = line.indexOf(" ");
      const tagName = spaceIdx === -1 ? line.slice(1) : line.slice(1, spaceIdx);
      const tagText = spaceIdx === -1 ? "" : line.slice(spaceIdx + 1).trim();
      activeTag = { name: tagName, text: tagText };
      tags.push(activeTag);
      continue;
    }

    if (activeTag) {
      activeTag.text = `${activeTag.text} ${line}`.trim();
    } else {
      descriptionLines.push(line);
    }
  }

  const description = normalizeWhitespace(descriptionLines.join(" "));
  return {
    description: description || undefined,
    tags,
    raw: normalizeWhitespace(content.join(" ")),
  };
}

function getNodeForJsDoc(node: ts.Node): ts.Node {
  if (!ts.isCallExpression(node)) {
    return node;
  }
  let current: ts.Node = node;
  while (current.parent && !ts.isExpressionStatement(current)) {
    current = current.parent;
  }
  return ts.isExpressionStatement(current) ? current : node;
}

function extractJsDoc(
  node: ts.Node,
  sourceFile: ts.SourceFile,
): ParsedJsDoc | undefined {
  const docNode = getNodeForJsDoc(node);
  const sourceText = sourceFile.getFullText();
  const commentRanges = ts.getLeadingCommentRanges(
    sourceText,
    docNode.getFullStart(),
  );
  if (!commentRanges) return undefined;

  for (let idx = commentRanges.length - 1; idx >= 0; idx -= 1) {
    const range = commentRanges[idx]!;
    if (range.kind !== ts.SyntaxKind.MultiLineCommentTrivia) continue;
    const text = sourceText.slice(range.pos, range.end);
    if (!text.startsWith("/**")) continue;
    return parseJsDocComment(text);
  }

  return undefined;
}

function normalizeObjectLiteralType(typeText: string): string {
  const trimmed = typeText.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return trimmed;

  const inner = trimmed.slice(1, -1).trim();
  if (!inner) return "{}";

  const parts = splitTopLevel(inner, ",");
  const normalized = parts
    .map((part) => {
      const value = part.trim();
      if (!value) return "";

      const colonIdx = findTopLevelChar(value, ":");
      if (colonIdx !== -1) {
        const key = value.slice(0, colonIdx).trim();
        let type = value.slice(colonIdx + 1).trim();
        if (type.startsWith("{") && type.endsWith("}")) {
          type = normalizeObjectLiteralType(type);
        }
        return `${key}: ${type || "unknown"}`;
      }

      const optionalMatch = /^([A-Za-z_][A-Za-z0-9_]*)\?$/.exec(value);
      if (optionalMatch) {
        return `${optionalMatch[1]}?: unknown`;
      }

      const bareMatch = /^([A-Za-z_][A-Za-z0-9_]*)$/.exec(value);
      if (bareMatch) {
        return `${bareMatch[1]}: unknown`;
      }

      return value;
    })
    .filter(Boolean);

  return `{ ${normalized.join("; ")} }`;
}

function normalizeResponseTypeText(input: string): string {
  let text = normalizeWhitespace(input);
  if (!text) return "unknown";
  text = text.replace(/\.$/, "");

  const arrayOfMatch = /^Array of (.+?) objects?$/i.exec(text);
  if (arrayOfMatch) {
    return `${normalizeResponseTypeText(arrayOfMatch[1]!)}[]`;
  }

  const simpleArrayMatch = /^Array of ([A-Z][A-Za-z0-9_]+)$/i.exec(text);
  if (simpleArrayMatch) {
    return `${simpleArrayMatch[1]!}[]`;
  }

  const updatedTypeMatch = /^Updated\s+([A-Z][A-Za-z0-9_]+)$/i.exec(text);
  if (updatedTypeMatch) {
    return updatedTypeMatch[1]!;
  }

  const objectMatch =
    /^(?:Created|Updated|The created|The updated)\s+([A-Z][A-Za-z0-9_]+)\s+object$/i.exec(
      text,
    ) || /^([A-Z][A-Za-z0-9_]+)\s+record$/i.exec(text);
  if (objectMatch) {
    return objectMatch[1]!;
  }

  const leadingTypeWord = /^([A-Z][A-Za-z0-9_]+)/.exec(text)?.[1];
  const genericLeadWords = new Set([
    "Map",
    "List",
    "Array",
    "File",
    "Confirmation",
    "Paginated",
    "Search",
    "Thread",
    "Channel",
    "Activity",
    "Sanitized",
  ]);
  if (leadingTypeWord && !genericLeadWords.has(leadingTypeWord)) {
    const lower = text.toLowerCase();
    if (
      lower.includes(" object") ||
      lower.includes(" with ") ||
      (lower.includes("(") && lower.endsWith(")"))
    ) {
      return leadingTypeWord;
    }
  }

  const recordMatch = /^Record<([A-Za-z_][A-Za-z0-9_]*),\s*(.+)>$/.exec(text);
  if (recordMatch) {
    return `Record<string, ${recordMatch[2]}>`;
  }

  const leadingTypeMatch = /^([A-Za-z_][A-Za-z0-9_<>[\]|, ]+)\s+\{.*\}$/.exec(
    text,
  );
  if (leadingTypeMatch) {
    return normalizeWhitespace(leadingTypeMatch[1]!);
  }

  if (text.startsWith("{") && text.endsWith("}")) {
    return normalizeObjectLiteralType(text);
  }

  return text;
}

function parseReturnTagText(tagText: string): RouteResponseDoc | undefined {
  let text = normalizeWhitespace(tagText);
  if (!text) return undefined;

  let statusCode: string | undefined;
  const statusMatch = /^\{(\d{3})\}\s*/.exec(text);
  if (statusMatch) {
    statusCode = statusMatch[1];
    text = text.slice(statusMatch[0].length).trim();
  }

  let typeText = text;
  let description: string | undefined;

  if (text.startsWith("{")) {
    let depth = 0;
    let endIdx = -1;
    for (let idx = 0; idx < text.length; idx += 1) {
      const char = text[idx];
      if (char === "{") depth += 1;
      if (char === "}") {
        depth -= 1;
        if (depth === 0) {
          endIdx = idx;
          break;
        }
      }
    }
    if (endIdx !== -1) {
      typeText = text.slice(0, endIdx + 1);
      const rest = text.slice(endIdx + 1).trim();
      if (rest) {
        description = rest.replace(/^-+\s*/, "").trim();
      }
    }
  } else {
    const dashIdx = findTopLevelSubstring(text, " - ");
    if (dashIdx !== -1) {
      typeText = text.slice(0, dashIdx).trim();
      description = text.slice(dashIdx + 3).trim() || undefined;
    }
  }

  const type = normalizeResponseTypeText(typeText);
  return {
    statusCode,
    raw: tagText.trim(),
    type,
    description,
  };
}

function discoverRoutesFromModule(routeModulePath: string): RawRoute[] {
  const sourceFile = parseSourceFile(routeModulePath);
  const honoInstances = collectHonoInstances(sourceFile);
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

        if (HTTP_METHODS.has(methodName)) {
          const firstArg = args[0];
          if (
            firstArg &&
            (ts.isStringLiteral(firstArg) ||
              ts.isNoSubstitutionTemplateLiteral(firstArg))
          ) {
            const method =
              methodName.toUpperCase() as DiscoveredRoute["method"];
            // Extract zValidator schemas
            const schemas = extractZValidatorInfo(args, sourceFile);

            // Extract JSDoc description and @returns metadata
            const jsDoc = extractJsDoc(node, sourceFile);
            const responses = (jsDoc?.tags ?? [])
              .filter((tag) => tag.name === "returns" || tag.name === "return")
              .map((tag) => parseReturnTagText(tag.text))
              .filter((value): value is RouteResponseDoc => Boolean(value));

            routes.push({
              objectName,
              method,
              path: firstArg.text,
              schemas,
              description: jsDoc?.description,
              responses,
            });
          }
        }
      }
    }
    ts.forEachChild(node, walk);
  }

  walk(sourceFile);
  return routes;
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
            (ts.isStringLiteral(args[0]!) ||
              ts.isNoSubstitutionTemplateLiteral(args[0]!)) &&
            ts.isIdentifier(args[1]!)
          ) {
            mountPoints.push({
              basePath: (
                args[0] as ts.StringLiteral | ts.NoSubstitutionTemplateLiteral
              ).text,
              routerName: (args[1] as ts.Identifier).text,
            });
          }
        } else if (
          HTTP_METHODS.has(methodName) &&
          args.length >= 1 &&
          (ts.isStringLiteral(args[0]!) ||
            ts.isNoSubstitutionTemplateLiteral(args[0]!))
        ) {
          appDirectRoutes.push({
            method: methodName.toUpperCase() as DiscoveredRoute["method"],
            path: normalizePath(
              (args[0] as ts.StringLiteral | ts.NoSubstitutionTemplateLiteral)
                .text,
            ),
            source: path.relative(ROOT, GATEWAY_INDEX),
            schemas: [],
            responses: [],
            group: inferGroup(
              normalizePath(
                (args[0] as ts.StringLiteral | ts.NoSubstitutionTemplateLiteral)
                  .text,
              ),
            ),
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

    const routes = discoverRoutesFromModule(modulePath);
    for (const route of routes) {
      const fullPath = joinPaths(mount.basePath, route.path);

      discovered.push({
        method: route.method,
        path: fullPath,
        source: path.relative(ROOT, modulePath),
        schemas: route.schemas.map((s) => ({
          ...s,
          fields: [],
        })),
        responses: route.responses,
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
          const range = commentRanges[i]!;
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

function collectTsFiles(
  dir: string,
  files: string[],
  ignoredDirs = new Set([
    "node_modules",
    "dist",
    "__tests__",
    "__integration__",
  ]),
): void {
  if (!fs.existsSync(dir)) return;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (ignoredDirs.has(entry.name)) continue;
      collectTsFiles(fullPath, files, ignoredDirs);
      continue;
    }
    if (!entry.name.endsWith(".ts")) continue;
    if (entry.name.endsWith(".test.ts") || entry.name.endsWith(".spec.ts"))
      continue;
    if (entry.name.endsWith(".d.ts")) continue;
    files.push(fullPath);
  }
}

function collectTypeSourceFiles(): string[] {
  const files: string[] = [];
  collectTsFiles(TYPES_SRC, files);
  collectTsFiles(GATEWAY_SRC, files);
  return files;
}

function getPropertyName(name: ts.PropertyName): string | undefined {
  if (ts.isIdentifier(name)) return name.text;
  if (ts.isStringLiteral(name)) return name.text;
  if (ts.isNumericLiteral(name)) return name.text;
  if (ts.isComputedPropertyName(name)) return name.getText();
  return undefined;
}

function parsePropertyTag(
  propertyTagText: string,
): { name: string; description?: string } | undefined {
  const normalized = normalizeWhitespace(propertyTagText);
  if (!normalized) return undefined;

  const withoutType = normalized.replace(/^\{[^}]+\}\s*/, "");
  const separatorIndex = withoutType.indexOf(" - ");
  const rawNamePart =
    separatorIndex === -1
      ? withoutType.trim()
      : withoutType.slice(0, separatorIndex).trim();
  const rawDescription =
    separatorIndex === -1
      ? undefined
      : withoutType.slice(separatorIndex + 3).trim();

  const rawName = rawNamePart.replace(/^\[/, "").replace(/\]$/, "");
  if (!/^[A-Za-z0-9_.:$]+$/.test(rawName)) return undefined;

  return {
    name: rawName,
    description: rawDescription || undefined,
  };
}

function extractTypeDocs(): Map<string, TypeDocEntry> {
  const typeDocs = new Map<string, TypeDocEntry>();
  const files = collectTypeSourceFiles();

  const score = (entry: TypeDocEntry): number => {
    let value = 0;
    if (entry.source.startsWith("packages/types/src/")) value += 200;
    if (entry.fields.length > 0) value += 50;
    value += entry.fields.length;
    if (entry.description) value += 10;
    return value;
  };

  const upsert = (entry: TypeDocEntry) => {
    const existing = typeDocs.get(entry.name);
    if (!existing || score(entry) > score(existing)) {
      typeDocs.set(entry.name, entry);
    }
  };

  for (const filePath of files) {
    const sourceFile = parseSourceFile(filePath);
    const source = path.relative(ROOT, filePath);

    const visitNode = (node: ts.Node) => {
      if (ts.isInterfaceDeclaration(node)) {
        const jsDoc = extractJsDoc(node, sourceFile);
        const propertyDocs = new Map<string, string>();
        for (const tag of jsDoc?.tags ?? []) {
          if (tag.name !== "property") continue;
          const parsed = parsePropertyTag(tag.text);
          if (parsed?.name && parsed.description) {
            propertyDocs.set(parsed.name, parsed.description);
          }
        }

        const fields: TypeFieldDoc[] = [];
        for (const member of node.members) {
          if (!ts.isPropertySignature(member) || !member.name) continue;
          const name = getPropertyName(member.name);
          if (!name) continue;

          const memberJsDoc = extractJsDoc(member, sourceFile);
          const type = member.type?.getText(sourceFile) || "unknown";
          fields.push({
            name,
            type,
            required: !member.questionToken,
            description: memberJsDoc?.description || propertyDocs.get(name),
          });
        }

        const extendsTypes: string[] = [];
        for (const clause of node.heritageClauses ?? []) {
          if (clause.token !== ts.SyntaxKind.ExtendsKeyword) continue;
          for (const heritageType of clause.types) {
            extendsTypes.push(heritageType.getText(sourceFile));
          }
        }

        upsert({
          name: node.name.text,
          kind: "interface",
          source,
          description: jsDoc?.description,
          fields,
          extends: extendsTypes,
        });
      } else if (ts.isTypeAliasDeclaration(node)) {
        const jsDoc = extractJsDoc(node, sourceFile);
        const fields: TypeFieldDoc[] = [];
        if (ts.isTypeLiteralNode(node.type)) {
          for (const member of node.type.members) {
            if (!ts.isPropertySignature(member) || !member.name) continue;
            const name = getPropertyName(member.name);
            if (!name) continue;
            const memberJsDoc = extractJsDoc(member, sourceFile);
            fields.push({
              name,
              type: member.type?.getText(sourceFile) || "unknown",
              required: !member.questionToken,
              description: memberJsDoc?.description,
            });
          }
        }

        upsert({
          name: node.name.text,
          kind: "type",
          source,
          description: jsDoc?.description,
          fields,
          extends: [],
          typeText: node.type.getText(sourceFile),
        });
      } else if (ts.isEnumDeclaration(node)) {
        const jsDoc = extractJsDoc(node, sourceFile);
        upsert({
          name: node.name.text,
          kind: "enum",
          source,
          description: jsDoc?.description,
          fields: node.members.map((member) => ({
            name: member.name.getText(sourceFile),
            type: "enum-member",
            required: true,
          })),
          extends: [],
          typeText: node.members
            .map((member) => `"${member.name.getText(sourceFile)}"`)
            .join(" | "),
        });
      }

      ts.forEachChild(node, visitNode);
    };

    visitNode(sourceFile);
  }

  return typeDocs;
}

function parseTypeExpressionNode(
  typeExpression: string,
): ts.TypeNode | undefined {
  const normalized = normalizeResponseTypeText(typeExpression);
  if (!normalized) return undefined;

  const source = ts.createSourceFile(
    "api-doc-type.ts",
    `type __ApiDocType = ${normalized};`,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const alias = source.statements.find(ts.isTypeAliasDeclaration);
  if (!alias) return undefined;
  if ((source as any).parseDiagnostics?.length > 0) return undefined;
  return alias.type;
}

function cloneResolvedType(
  resolved?: ResolvedTypeDoc,
): ResolvedTypeDoc | undefined {
  if (!resolved) return undefined;
  return {
    ...resolved,
    fields: resolved.fields?.map((field) => ({
      ...field,
      resolved: cloneResolvedType(field.resolved),
    })),
    itemType: cloneResolvedType(resolved.itemType),
    variants: resolved.variants?.map((variant) => cloneResolvedType(variant)!),
  };
}

function dedupeTypeFields(fields: TypeFieldDoc[]): TypeFieldDoc[] {
  const map = new Map<string, TypeFieldDoc>();
  for (const field of fields) {
    map.set(field.name, field);
  }
  return Array.from(map.values());
}

const MAX_TYPE_RESOLUTION_DEPTH = 6;

function resolveTypeNode(
  node: ts.TypeNode,
  typeDocs: Map<string, TypeDocEntry>,
  seen: Set<string>,
  depth: number,
): ResolvedTypeDoc {
  if (depth > MAX_TYPE_RESOLUTION_DEPTH) {
    return { kind: "reference", type: node.getText() };
  }

  if (ts.isTypeLiteralNode(node)) {
    const fields: TypeFieldDoc[] = [];
    for (const member of node.members) {
      if (!ts.isPropertySignature(member) || !member.name) continue;
      const name = getPropertyName(member.name);
      if (!name) continue;
      const typeText = member.type?.getText() || "unknown";
      const resolved = member.type
        ? resolveTypeNode(member.type, typeDocs, seen, depth + 1)
        : undefined;
      fields.push({
        name,
        type: typeText,
        required: !member.questionToken,
        resolved,
      });
    }
    return { kind: "object", type: node.getText(), fields };
  }

  if (ts.isArrayTypeNode(node)) {
    const itemType = resolveTypeNode(
      node.elementType,
      typeDocs,
      seen,
      depth + 1,
    );
    return {
      kind: "array",
      type: `${itemType.type}[]`,
      itemType,
    };
  }

  if (ts.isTypeReferenceNode(node)) {
    const typeName = node.typeName.getText();

    if (typeName === "Array" && node.typeArguments?.[0]) {
      const itemType = resolveTypeNode(
        node.typeArguments[0],
        typeDocs,
        seen,
        depth + 1,
      );
      return {
        kind: "array",
        type: `${itemType.type}[]`,
        itemType,
      };
    }

    if (typeName === "Record" && node.typeArguments?.[1]) {
      const valueType = resolveTypeNode(
        node.typeArguments[1],
        typeDocs,
        seen,
        depth + 1,
      );
      return {
        kind: "record",
        type: node.getText(),
        itemType: valueType,
      };
    }

    const referenced = typeDocs.get(typeName);
    if (!referenced) {
      return { kind: "reference", type: node.getText() };
    }

    if (seen.has(typeName)) {
      return {
        kind: "reference",
        type: typeName,
        description: referenced.description,
      };
    }

    seen.add(typeName);

    const inheritedFields: TypeFieldDoc[] = [];
    for (const baseType of referenced.extends) {
      const baseResolved = resolveTypeExpression(
        baseType,
        typeDocs,
        seen,
        depth + 1,
      );
      if (baseResolved?.fields?.length) {
        inheritedFields.push(
          ...baseResolved.fields.map((field) => ({
            ...field,
            resolved: cloneResolvedType(field.resolved),
          })),
        );
      }
    }

    let resolved: ResolvedTypeDoc;
    if (referenced.fields.length > 0 || inheritedFields.length > 0) {
      const ownFields = referenced.fields.map((field) => ({
        ...field,
        resolved: resolveTypeExpression(field.type, typeDocs, seen, depth + 1),
      }));
      resolved = {
        kind: "object",
        type: typeName,
        description: referenced.description,
        fields: dedupeTypeFields([...inheritedFields, ...ownFields]),
      };
    } else if (referenced.typeText) {
      const aliasResolved = resolveTypeExpression(
        referenced.typeText,
        typeDocs,
        seen,
        depth + 1,
      );
      if (aliasResolved) {
        resolved = {
          ...aliasResolved,
          type: typeName,
          description: referenced.description || aliasResolved.description,
        };
      } else {
        resolved = {
          kind: "reference",
          type: typeName,
          description: referenced.description,
        };
      }
    } else {
      resolved = {
        kind: "reference",
        type: typeName,
        description: referenced.description,
      };
    }

    seen.delete(typeName);
    return resolved;
  }

  if (ts.isUnionTypeNode(node)) {
    const variants = node.types.map((typeNode) =>
      resolveTypeNode(typeNode, typeDocs, seen, depth + 1),
    );
    return {
      kind: "union",
      type: node.getText(),
      variants,
    };
  }

  if (ts.isIntersectionTypeNode(node)) {
    const variants = node.types.map((typeNode) =>
      resolveTypeNode(typeNode, typeDocs, seen, depth + 1),
    );
    const mergedFields = dedupeTypeFields(
      variants.flatMap((variant) => variant.fields ?? []),
    );
    return {
      kind: "intersection",
      type: node.getText(),
      fields: mergedFields.length > 0 ? mergedFields : undefined,
      variants,
    };
  }

  if (ts.isParenthesizedTypeNode(node)) {
    return resolveTypeNode(node.type, typeDocs, seen, depth + 1);
  }

  if (
    ts.isLiteralTypeNode(node) ||
    node.kind === ts.SyntaxKind.StringKeyword ||
    node.kind === ts.SyntaxKind.NumberKeyword ||
    node.kind === ts.SyntaxKind.BooleanKeyword ||
    node.kind === ts.SyntaxKind.NullKeyword ||
    node.kind === ts.SyntaxKind.UndefinedKeyword ||
    node.kind === ts.SyntaxKind.UnknownKeyword ||
    node.kind === ts.SyntaxKind.AnyKeyword ||
    node.kind === ts.SyntaxKind.VoidKeyword ||
    node.kind === ts.SyntaxKind.NeverKeyword
  ) {
    return { kind: "primitive", type: node.getText() };
  }

  return { kind: "unknown", type: node.getText() };
}

function resolveTypeExpression(
  typeExpression: string,
  typeDocs: Map<string, TypeDocEntry>,
  seen: Set<string> = new Set(),
  depth = 0,
): ResolvedTypeDoc | undefined {
  const typeNode = parseTypeExpressionNode(typeExpression);
  if (!typeNode) return undefined;
  return resolveTypeNode(typeNode, typeDocs, seen, depth);
}

function resolvedTypeToSchemaFields(resolved?: ResolvedTypeDoc): SchemaField[] {
  if (!resolved) return [];

  let fields: TypeFieldDoc[] = [];
  if (resolved.fields?.length) {
    fields = resolved.fields;
  } else if (resolved.kind === "array" && resolved.itemType?.fields?.length) {
    fields = resolved.itemType.fields;
  }

  return fields.map((field) => ({
    name: field.name,
    type: field.type,
    required: field.required,
    constraints: [],
    description: field.description,
  }));
}

// ---------------------------------------------------------------------------
// Response type matching
// ---------------------------------------------------------------------------

function matchResponseType(
  method: string,
  routePath: string,
  typeDocs: Map<string, TypeDocEntry>,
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
    if (typeDocs.has(capitalized)) return `${capitalized}[]`;
  }
  if (method === "GET" && isParamSegment) {
    if (typeDocs.has(capitalized)) return capitalized;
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
  const typeDocsMap = extractTypeDocs();
  const types = Array.from(typeDocsMap.values()).sort((a, b) =>
    a.name.localeCompare(b.name),
  );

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

    event.payload = resolveTypeExpression(event.payloadType, typeDocsMap);
    if (event.fields.length === 0 && event.payload) {
      event.fields = resolvedTypeToSchemaFields(event.payload);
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

    if (route.responses.length === 0) {
      const fallbackType = matchResponseType(
        route.method,
        route.path,
        typeDocsMap,
      );
      if (fallbackType) {
        route.responses.push({
          raw: fallbackType,
          type: fallbackType,
        });
      }
    }

    for (const response of route.responses) {
      response.resolved = resolveTypeExpression(response.type, typeDocsMap);
    }

    route.responseType = route.responses[0]?.type;
  }

  for (const typeDoc of types) {
    if (typeDoc.fields.length > 0) {
      typeDoc.fields = typeDoc.fields.map((field) => ({
        ...field,
        resolved: resolveTypeExpression(field.type, typeDocsMap),
      }));
      continue;
    }

    if (typeDoc.typeText) {
      const aliasResolved = resolveTypeExpression(
        typeDoc.typeText,
        typeDocsMap,
      );
      if (aliasResolved?.fields?.length) {
        typeDoc.fields = aliasResolved.fields;
      }
    }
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
    types,
    stats: {
      totalRoutes: routes.length,
      totalWsEvents: wsEvents.length,
      totalTypes: types.length,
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

const MAX_FORMAT_DEPTH = 3;

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function routeResponseSummary(route: DiscoveredRoute): string {
  if (route.responses.length === 0) return "—";
  const summaries = route.responses.slice(0, 2).map((response) => {
    const status = response.statusCode ? `${response.statusCode} ` : "";
    return `${status}${response.type}`;
  });
  if (route.responses.length > 2) summaries.push("…");
  return summaries.join(" | ");
}

function appendTypeFieldLines(
  lines: string[],
  fields: TypeFieldDoc[],
  indent: number,
  depth: number,
): void {
  if (depth > MAX_FORMAT_DEPTH) return;
  const pad = " ".repeat(indent);

  for (const field of fields) {
    const optional = field.required ? "" : "?";
    const description = field.description ? ` — ${field.description}` : "";
    lines.push(`${pad}${field.name}${optional}: ${field.type}${description}`);

    const resolved = field.resolved;
    if (!resolved) continue;

    if (resolved.kind === "object" && resolved.fields?.length) {
      appendTypeFieldLines(lines, resolved.fields, indent + 2, depth + 1);
      continue;
    }

    if (
      resolved.kind === "array" &&
      resolved.itemType?.kind === "object" &&
      resolved.itemType.fields?.length
    ) {
      lines.push(`${pad}  [items]: ${resolved.itemType.type}`);
      appendTypeFieldLines(
        lines,
        resolved.itemType.fields,
        indent + 4,
        depth + 1,
      );
      continue;
    }

    if (resolved.kind === "record" && resolved.itemType) {
      lines.push(`${pad}  [key: string]: ${resolved.itemType.type}`);
      if (resolved.itemType.fields?.length) {
        appendTypeFieldLines(
          lines,
          resolved.itemType.fields,
          indent + 4,
          depth + 1,
        );
      }
      continue;
    }

    if (resolved.kind === "union" && resolved.variants?.length) {
      lines.push(
        `${pad}  variants: ${resolved.variants.map((variant) => variant.type).join(" | ")}`,
      );
    }
  }
}

function appendResolvedTypeLines(
  lines: string[],
  resolved: ResolvedTypeDoc | undefined,
  indent: number,
): void {
  if (!resolved) return;

  if (resolved.kind === "object" && resolved.fields?.length) {
    appendTypeFieldLines(lines, resolved.fields, indent, 0);
    return;
  }

  if (
    resolved.kind === "array" &&
    resolved.itemType?.kind === "object" &&
    resolved.itemType.fields?.length
  ) {
    const pad = " ".repeat(indent);
    lines.push(`${pad}[items]: ${resolved.itemType.type}`);
    appendTypeFieldLines(lines, resolved.itemType.fields, indent + 2, 0);
    return;
  }

  if (resolved.kind === "record" && resolved.itemType) {
    const pad = " ".repeat(indent);
    lines.push(`${pad}[key: string]: ${resolved.itemType.type}`);
    if (resolved.itemType.fields?.length) {
      appendTypeFieldLines(lines, resolved.itemType.fields, indent + 2, 0);
    }
    return;
  }

  if (resolved.kind === "union" && resolved.variants?.length) {
    const pad = " ".repeat(indent);
    lines.push(
      `${pad}variants: ${resolved.variants.map((variant) => variant.type).join(" | ")}`,
    );
  }
}

function renderTypeFieldTreeHtml(fields: TypeFieldDoc[], depth = 0): string {
  if (depth > MAX_FORMAT_DEPTH || fields.length === 0) return "";

  const items = fields
    .map((field) => {
      const optional = field.required ? "" : "?";
      const description = field.description
        ? `<div class="field-description">${escapeHtml(field.description)}</div>`
        : "";

      let nested = "";
      if (field.resolved?.kind === "object" && field.resolved.fields?.length) {
        nested = renderTypeFieldTreeHtml(field.resolved.fields, depth + 1);
      } else if (
        field.resolved?.kind === "array" &&
        field.resolved.itemType?.kind === "object" &&
        field.resolved.itemType.fields?.length
      ) {
        nested = `<div class="nested-label">items: ${escapeHtml(field.resolved.itemType.type)}</div>${renderTypeFieldTreeHtml(field.resolved.itemType.fields, depth + 1)}`;
      } else if (
        field.resolved?.kind === "record" &&
        field.resolved.itemType?.fields?.length
      ) {
        nested = `<div class="nested-label">[key: string]: ${escapeHtml(field.resolved.itemType.type)}</div>${renderTypeFieldTreeHtml(field.resolved.itemType.fields, depth + 1)}`;
      } else if (
        field.resolved?.kind === "union" &&
        field.resolved.variants?.length
      ) {
        nested = `<div class="nested-label">variants: ${escapeHtml(field.resolved.variants.map((variant) => variant.type).join(" | "))}</div>`;
      }

      return `<li><div class="field-line"><code>${escapeHtml(field.name)}${optional}</code><span class="field-sep">:</span><span class="field-type">${escapeHtml(field.type)}</span></div>${description}${nested}</li>`;
    })
    .join("");

  return `<ul class="field-tree depth-${depth}">${items}</ul>`;
}

function renderSchemaFieldsHtml(fields: SchemaField[]): string {
  if (fields.length === 0) {
    return '<div class="muted">(schema fields not resolved)</div>';
  }
  const items = fields
    .map((field) => {
      const optional = field.required ? "" : "?";
      const constraints =
        field.constraints.length > 0
          ? `<span class="constraints">${escapeHtml(field.constraints.join(" "))}</span>`
          : "";
      return `<li><code>${escapeHtml(field.name)}${optional}</code><span class="field-sep">:</span><span class="field-type">${escapeHtml(field.type)}</span>${constraints}</li>`;
    })
    .join("");
  return `<ul class="schema-field-list">${items}</ul>`;
}

function renderResolvedTypeHtml(resolved?: ResolvedTypeDoc): string {
  if (!resolved)
    return '<div class="muted">(response structure not resolved)</div>';

  if (resolved.kind === "object" && resolved.fields?.length) {
    return renderTypeFieldTreeHtml(resolved.fields);
  }

  if (
    resolved.kind === "array" &&
    resolved.itemType?.kind === "object" &&
    resolved.itemType.fields?.length
  ) {
    return `<div class="nested-label">items: ${escapeHtml(resolved.itemType.type)}</div>${renderTypeFieldTreeHtml(resolved.itemType.fields)}`;
  }

  if (resolved.kind === "record" && resolved.itemType?.fields?.length) {
    return `<div class="nested-label">[key: string]: ${escapeHtml(resolved.itemType.type)}</div>${renderTypeFieldTreeHtml(resolved.itemType.fields)}`;
  }

  if (resolved.kind === "union" && resolved.variants?.length) {
    return `<div class="nested-label">variants: ${escapeHtml(resolved.variants.map((variant) => variant.type).join(" | "))}</div>`;
  }

  return `<div class="muted">${escapeHtml(resolved.type)}</div>`;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function formatList(manifest: ApiManifest): string {
  const lines: string[] = [];
  lines.push(`REST API — ${manifest.stats.totalRoutes} endpoints`);
  lines.push("");

  const groups = new Map<string, DiscoveredRoute[]>();
  for (const route of manifest.routes) {
    if (!groups.has(route.group)) groups.set(route.group, []);
    groups.get(route.group)!.push(route);
  }

  for (const [group, groupRoutes] of groups) {
    lines.push(group);
    for (const route of groupRoutes) {
      const method = route.method.padEnd(6);
      const path = route.path.padEnd(52);
      const schemaSummary =
        route.schemas.length > 0
          ? route.schemas
              .map((schema) => `${schema.location}:${schema.schemaName}`)
              .join(", ")
          : "—";
      const responseSummary = routeResponseSummary(route);
      lines.push(
        `  ${method} ${path} ${schemaSummary.padEnd(34)} → ${responseSummary}`,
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
  const route = manifest.routes.find((entry) => {
    const key = routePolicyKey(entry.method, entry.path);
    return key === target || key.toLowerCase() === target.toLowerCase();
  });

  if (!route) {
    return `No route found matching "${target}"\n\nUse: bun run scripts/api-tool.ts list`;
  }

  const lines: string[] = [];
  lines.push(`${route.method} ${route.path}`);

  if (route.description) {
    lines.push("");
    lines.push(route.description);
  }

  if (route.policy) {
    const policy = route.policy;
    lines.push("");
    lines.push(
      `Auth: ${policy.auth}, authorization: ${policy.authorization}${policy.requiredScopes ? ` (${policy.requiredScopes.join(", ")})` : ""}`,
    );
    if (policy.requiredPermissions?.length) {
      lines.push(`Permissions: ${policy.requiredPermissions.join(", ")}`);
    }
    lines.push(`Visibility: ${policy.visibility}`);
  }

  lines.push(`Source: ${route.source}`);

  const pathParams = route.path.match(/:([a-zA-Z0-9_]+)/g);
  if (pathParams) {
    lines.push("");
    lines.push("Path Params:");
    for (const pathParam of pathParams) {
      lines.push(`  ${pathParam.slice(1)}: string`);
    }
  }

  if (route.schemas.length > 0) {
    lines.push("");
    lines.push("Request:");
    for (const schema of route.schemas) {
      const label =
        schema.location === "json"
          ? "Body"
          : schema.location === "query"
            ? "Query"
            : "Params";
      lines.push(`  ${label} (${schema.schemaName})`);
      if (schema.fields.length === 0) {
        lines.push("    (schema fields not resolved)");
        continue;
      }
      for (const field of schema.fields) {
        const optional = field.required ? "" : "?";
        const constraints =
          field.constraints.length > 0
            ? `  ${field.constraints.join(" ")}`
            : "";
        lines.push(`    ${field.name}${optional}: ${field.type}${constraints}`);
      }
    }
  }

  lines.push("");
  lines.push("Responses:");
  if (route.responses.length === 0) {
    lines.push("  (response not documented)");
  } else {
    for (const response of route.responses) {
      const status = response.statusCode ? `[${response.statusCode}] ` : "";
      lines.push(`  ${status}${response.type}`);
      if (response.description) {
        lines.push(`    ${response.description}`);
      }
      appendResolvedTypeLines(lines, response.resolved, 4);
    }
  }

  return lines.join("\n");
}

function formatWS(manifest: ApiManifest): string {
  const lines: string[] = [];
  const clientEvents = manifest.wsEvents.filter(
    (event) => event.direction === "client-to-server",
  );
  const serverEvents = manifest.wsEvents.filter(
    (event) => event.direction === "server-to-client",
  );

  lines.push(
    `WebSocket Events — ${clientEvents.length} client→server, ${serverEvents.length} server→client`,
  );
  lines.push("");

  const renderEvents = (
    title: string,
    events: WSEvent[],
    direction: "C→S" | "S→C",
  ) => {
    lines.push(title);
    for (const event of events) {
      lines.push(`  [${direction}] ${event.name}: ${event.payloadType}`);
      if (event.description) {
        lines.push(`    ${event.description}`);
      }
      appendResolvedTypeLines(lines, event.payload, 4);
    }
    lines.push("");
  };

  renderEvents("Client → Server", clientEvents, "C→S");
  renderEvents("Server → Client", serverEvents, "S→C");

  return lines.join("\n");
}

function formatType(manifest: ApiManifest, typeQuery: string): string {
  const lowerQuery = typeQuery.toLowerCase();
  const exact = manifest.types.find(
    (typeDoc) => typeDoc.name.toLowerCase() === lowerQuery,
  );
  const matches = exact
    ? [exact]
    : manifest.types.filter((typeDoc) =>
        typeDoc.name.toLowerCase().includes(lowerQuery),
      );

  if (matches.length === 0) {
    return `No type found matching "${typeQuery}"`;
  }

  const lines: string[] = [];
  for (const [index, typeDoc] of matches.slice(0, 10).entries()) {
    if (index > 0) lines.push("");
    lines.push(`${typeDoc.name} (${typeDoc.kind})`);
    lines.push(`Source: ${typeDoc.source}`);
    if (typeDoc.extends.length > 0) {
      lines.push(`Extends: ${typeDoc.extends.join(", ")}`);
    }
    if (typeDoc.description) {
      lines.push(typeDoc.description);
    }

    if (typeDoc.fields.length > 0) {
      lines.push("Fields:");
      appendTypeFieldLines(lines, typeDoc.fields, 2, 0);
    } else if (typeDoc.typeText) {
      lines.push(`Type: ${typeDoc.typeText}`);
    } else {
      lines.push("(no fields)");
    }
  }

  if (matches.length > 10) {
    lines.push("");
    lines.push(`... ${matches.length - 10} more matches`);
  }

  return lines.join("\n");
}

function formatContext(manifest: ApiManifest, domain: string): string {
  const lines: string[] = [];
  const lowerDomain = domain.toLowerCase();
  lines.push(`Context pack for: ${domain}`);
  lines.push("");

  const matchingRoutes = manifest.routes.filter(
    (route) =>
      route.path.toLowerCase().includes(lowerDomain) ||
      route.group.toLowerCase().includes(lowerDomain) ||
      route.description?.toLowerCase().includes(lowerDomain),
  );

  if (matchingRoutes.length > 0) {
    lines.push(`REST Endpoints (${matchingRoutes.length}):`);
    for (const route of matchingRoutes.slice(0, 20)) {
      lines.push(
        `  ${route.method.padEnd(6)} ${route.path} → ${routeResponseSummary(route)}`,
      );
      if (route.schemas.length > 0) {
        lines.push(
          `    request: ${route.schemas.map((schema) => `${schema.location}:${schema.schemaName}`).join(", ")}`,
        );
      }
    }
    if (matchingRoutes.length > 20) {
      lines.push(`  ... ${matchingRoutes.length - 20} more`);
    }
    lines.push("");
  }

  const matchingEvents = manifest.wsEvents.filter(
    (event) =>
      event.name.toLowerCase().includes(lowerDomain) ||
      event.description?.toLowerCase().includes(lowerDomain) ||
      event.payloadType.toLowerCase().includes(lowerDomain),
  );

  if (matchingEvents.length > 0) {
    lines.push(`WebSocket Events (${matchingEvents.length}):`);
    for (const event of matchingEvents.slice(0, 20)) {
      const direction = event.direction === "client-to-server" ? "C→S" : "S→C";
      lines.push(`  [${direction}] ${event.name}: ${event.payloadType}`);
      appendResolvedTypeLines(lines, event.payload, 4);
    }
    if (matchingEvents.length > 20) {
      lines.push(`  ... ${matchingEvents.length - 20} more`);
    }
    lines.push("");
  }

  const matchingTypes = manifest.types.filter(
    (typeDoc) =>
      typeDoc.name.toLowerCase().includes(lowerDomain) ||
      typeDoc.description?.toLowerCase().includes(lowerDomain),
  );

  if (matchingTypes.length > 0) {
    lines.push(`Related Types (${matchingTypes.length}):`);
    for (const typeDoc of matchingTypes.slice(0, 15)) {
      lines.push(`  ${typeDoc.name} (${typeDoc.kind})`);
      appendTypeFieldLines(lines, typeDoc.fields.slice(0, 6), 4, 0);
    }
    if (matchingTypes.length > 15) {
      lines.push(`  ... ${matchingTypes.length - 15} more`);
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
  const methodClass: Record<DiscoveredRoute["method"], string> = {
    GET: "method-get",
    POST: "method-post",
    PUT: "method-put",
    PATCH: "method-patch",
    DELETE: "method-delete",
    OPTIONS: "method-options",
  };

  const groupedRoutes = new Map<string, DiscoveredRoute[]>();
  for (const route of manifest.routes) {
    if (!groupedRoutes.has(route.group)) groupedRoutes.set(route.group, []);
    groupedRoutes.get(route.group)!.push(route);
  }

  const groupLinks = Array.from(groupedRoutes.entries())
    .map(
      ([group, routes]) =>
        `<a href="#group-${slugify(group)}">${escapeHtml(group)} <span>${routes.length}</span></a>`,
    )
    .join("");

  const routeCards = Array.from(groupedRoutes.entries())
    .map(([group, routes]) => {
      const cards = routes
        .map((route) => {
          const routeId = `route-${slugify(`${route.method}-${route.path}`)}`;
          const searchText = [
            route.method,
            route.path,
            route.group,
            route.description || "",
            route.schemas.map((schema) => schema.schemaName).join(" "),
            route.responses.map((response) => response.type).join(" "),
          ]
            .join(" ")
            .toLowerCase();

          const requestBlocks =
            route.schemas.length === 0
              ? '<div class="muted">No request body/query schema declared.</div>'
              : route.schemas
                  .map((schema) => {
                    const label =
                      schema.location === "json"
                        ? "Body"
                        : schema.location === "query"
                          ? "Query"
                          : "Params";
                    return `<div class="panel"><div class="panel-title">${label} <code>${escapeHtml(schema.schemaName)}</code></div>${renderSchemaFieldsHtml(schema.fields)}</div>`;
                  })
                  .join("");

          const responseBlocks =
            route.responses.length === 0
              ? '<div class="muted">No @returns JSDoc found for this route.</div>'
              : route.responses
                  .map((response) => {
                    const status = response.statusCode
                      ? `<span class="status">${escapeHtml(response.statusCode)}</span>`
                      : "";
                    const responseDescription = response.description
                      ? `<div class="response-description">${escapeHtml(response.description)}</div>`
                      : "";
                    return `<div class="panel"><div class="panel-title">${status}<code>${escapeHtml(response.type)}</code></div>${responseDescription}${renderResolvedTypeHtml(response.resolved)}</div>`;
                  })
                  .join("");

          const routeDescription = route.description
            ? `<p class="route-description">${escapeHtml(route.description)}</p>`
            : "";

          const authSummary = route.policy
            ? `<div class="route-meta-row"><strong>Auth:</strong> ${escapeHtml(route.policy.auth)} | <strong>Authorization:</strong> ${escapeHtml(route.policy.authorization)} | <strong>Visibility:</strong> <span class="visibility vis-${escapeHtml(route.policy.visibility)}">${escapeHtml(route.policy.visibility)}</span></div>`
            : '<div class="route-meta-row muted">No route security policy metadata.</div>';

          return `<details class="card route-card searchable" id="${routeId}" data-search="${escapeHtml(searchText)}">
            <summary>
              <span class="method-chip ${methodClass[route.method]}">${route.method}</span>
              <code class="route-path">${escapeHtml(route.path)}</code>
              <span class="route-summary">${escapeHtml(routeResponseSummary(route))}</span>
            </summary>
            <div class="card-body">
              ${routeDescription}
              ${authSummary}
              <div class="route-meta-row"><strong>Source:</strong> <code>${escapeHtml(route.source)}</code></div>
              <div class="grid">
                <section>
                  <h4>Request</h4>
                  ${requestBlocks}
                </section>
                <section>
                  <h4>Responses</h4>
                  ${responseBlocks}
                </section>
              </div>
            </div>
          </details>`;
        })
        .join("");

      return `<section id="group-${slugify(group)}" class="route-group">
        <h3>${escapeHtml(group)} <span>${routes.length}</span></h3>
        ${cards}
      </section>`;
    })
    .join("");

  const wsCards = manifest.wsEvents
    .map((event) => {
      const direction =
        event.direction === "client-to-server"
          ? "Client → Server"
          : "Server → Client";
      const searchText = [
        event.name,
        direction,
        event.payloadType,
        event.description || "",
      ]
        .join(" ")
        .toLowerCase();
      const description = event.description
        ? `<p class="route-description">${escapeHtml(event.description)}</p>`
        : "";
      return `<details class="card searchable" data-search="${escapeHtml(searchText)}">
        <summary>
          <span class="direction-badge">${escapeHtml(direction)}</span>
          <code class="route-path">${escapeHtml(event.name)}</code>
          <span class="route-summary">${escapeHtml(event.payloadType)}</span>
        </summary>
        <div class="card-body">
          ${description}
          <div class="panel">
            <div class="panel-title">Payload <code>${escapeHtml(event.payloadType)}</code></div>
            ${renderResolvedTypeHtml(event.payload)}
          </div>
        </div>
      </details>`;
    })
    .join("");

  const typeCards = manifest.types
    .map((typeDoc) => {
      const searchText = [
        typeDoc.name,
        typeDoc.kind,
        typeDoc.description || "",
        typeDoc.fields.map((field) => `${field.name} ${field.type}`).join(" "),
      ]
        .join(" ")
        .toLowerCase();
      const description = typeDoc.description
        ? `<p class="route-description">${escapeHtml(typeDoc.description)}</p>`
        : "";
      const extendsInfo =
        typeDoc.extends.length > 0
          ? `<div class="route-meta-row"><strong>Extends:</strong> <code>${escapeHtml(typeDoc.extends.join(", "))}</code></div>`
          : "";
      const typeText =
        typeDoc.fields.length === 0 && typeDoc.typeText
          ? `<div class="route-meta-row"><strong>Type:</strong> <code>${escapeHtml(typeDoc.typeText)}</code></div>`
          : "";

      return `<details class="card searchable" data-search="${escapeHtml(searchText)}">
        <summary>
          <span class="type-kind">${escapeHtml(typeDoc.kind)}</span>
          <code class="route-path">${escapeHtml(typeDoc.name)}</code>
          <span class="route-summary">${escapeHtml(typeDoc.source)}</span>
        </summary>
        <div class="card-body">
          ${description}
          ${extendsInfo}
          ${typeText}
          ${
            typeDoc.fields.length > 0
              ? `<div class="panel"><div class="panel-title">Fields</div>${renderTypeFieldTreeHtml(typeDoc.fields)}</div>`
              : '<div class="muted">(no fields)</div>'
          }
        </div>
      </details>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Commune API Reference</title>
  <style>
    :root {
      --bg-main: #f6f7f4;
      --bg-panel: #ffffff;
      --bg-soft: #ebede7;
      --text-main: #1d2a23;
      --text-muted: #5f6f66;
      --border: #d8ddd6;
      --accent: #0e8f72;
      --accent-soft: #d8f4ed;
      --shadow: 0 14px 28px rgba(23, 33, 28, 0.08);
      --radius: 14px;
      --mono: "IBM Plex Mono", "Fira Code", "SFMono-Regular", Consolas, monospace;
      --sans: "IBM Plex Sans", "Avenir Next", "Segoe UI", sans-serif;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: var(--sans);
      color: var(--text-main);
      background:
        radial-gradient(circle at 12% 0%, #fff7d7 0%, rgba(255, 247, 215, 0) 38%),
        radial-gradient(circle at 100% 20%, #ddf2ff 0%, rgba(221, 242, 255, 0) 42%),
        var(--bg-main);
    }
    a { color: var(--accent); text-decoration: none; }
    a:hover { text-decoration: underline; }
    .layout {
      display: grid;
      grid-template-columns: minmax(220px, 300px) minmax(0, 1fr);
      min-height: 100vh;
    }
    aside {
      position: sticky;
      top: 0;
      height: 100vh;
      overflow-y: auto;
      border-right: 1px solid var(--border);
      background: color-mix(in oklab, var(--bg-panel) 86%, #e9f8f1 14%);
      padding: 1.25rem 1rem;
    }
    .brand {
      font-size: 1.1rem;
      font-weight: 700;
      margin-bottom: 0.35rem;
    }
    .generated {
      color: var(--text-muted);
      font-size: 0.8rem;
      margin-bottom: 1rem;
      line-height: 1.3;
    }
    .search-box {
      width: 100%;
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 0.65rem 0.75rem;
      font: inherit;
      margin-bottom: 1rem;
      background: var(--bg-panel);
    }
    .nav-block { margin-bottom: 1.25rem; }
    .nav-block h4 {
      margin: 0 0 0.5rem;
      font-size: 0.72rem;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--text-muted);
    }
    .nav-links { display: grid; gap: 0.35rem; }
    .nav-links a {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-radius: 9px;
      padding: 0.4rem 0.55rem;
      color: var(--text-main);
      font-size: 0.88rem;
    }
    .nav-links a:hover { background: var(--bg-soft); text-decoration: none; }
    .nav-links span {
      font-size: 0.74rem;
      color: var(--text-muted);
      background: var(--bg-soft);
      border-radius: 999px;
      padding: 0.08rem 0.45rem;
    }
    main { padding: 1.5rem 2rem 4rem; }
    .heading {
      display: flex;
      justify-content: space-between;
      gap: 1rem;
      align-items: flex-end;
      flex-wrap: wrap;
      margin-bottom: 1.1rem;
    }
    h1 {
      margin: 0;
      font-size: clamp(1.4rem, 2.2vw, 2rem);
    }
    .subtitle { color: var(--text-muted); margin-top: 0.35rem; }
    .stats {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
      gap: 0.7rem;
      margin-bottom: 1.25rem;
    }
    .stat {
      background: var(--bg-panel);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 0.8rem 0.9rem;
      box-shadow: var(--shadow);
    }
    .stat-value { font-size: 1.35rem; font-weight: 700; line-height: 1.1; }
    .stat-label { color: var(--text-muted); font-size: 0.82rem; margin-top: 0.25rem; }
    section.anchor-section { margin-top: 2rem; }
    section.anchor-section > h2 {
      margin: 0 0 0.8rem;
      font-size: 1.25rem;
    }
    .route-group { margin-bottom: 1.6rem; }
    .route-group h3 {
      margin: 0 0 0.6rem;
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .route-group h3 span {
      font-size: 0.8rem;
      color: var(--text-muted);
      background: var(--bg-soft);
      border-radius: 999px;
      padding: 0.12rem 0.5rem;
    }
    .card {
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--bg-panel);
      margin-bottom: 0.6rem;
      box-shadow: var(--shadow);
      overflow: clip;
    }
    .card summary {
      list-style: none;
      display: flex;
      align-items: center;
      gap: 0.6rem;
      padding: 0.75rem 0.85rem;
      cursor: pointer;
      background: linear-gradient(180deg, #ffffff, #f8faf8);
    }
    .card summary::-webkit-details-marker { display: none; }
    .card-body { border-top: 1px solid var(--border); padding: 0.85rem; }
    .method-chip {
      font-size: 0.72rem;
      font-weight: 700;
      letter-spacing: 0.06em;
      min-width: 56px;
      text-align: center;
      border-radius: 999px;
      padding: 0.18rem 0.5rem;
      color: #fff;
    }
    .method-get { background: #0077d8; }
    .method-post { background: #0a8c5e; }
    .method-put { background: #bf5b05; }
    .method-patch { background: #7a52d1; }
    .method-delete { background: #c0392b; }
    .method-options { background: #5f6f66; }
    .direction-badge, .type-kind, .status {
      font-size: 0.72rem;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      border-radius: 999px;
      padding: 0.18rem 0.5rem;
      background: var(--bg-soft);
      color: var(--text-muted);
      font-weight: 700;
    }
    .status { color: #0b7f66; background: var(--accent-soft); }
    .route-path {
      font-family: var(--mono);
      font-size: 0.86rem;
      background: color-mix(in oklab, var(--bg-soft) 62%, #fff 38%);
      border-radius: 8px;
      padding: 0.2rem 0.35rem;
    }
    .route-summary {
      margin-left: auto;
      color: var(--text-muted);
      font-size: 0.82rem;
      text-align: right;
    }
    .route-description { margin: 0 0 0.7rem; color: var(--text-main); line-height: 1.45; }
    .route-meta-row { font-size: 0.84rem; color: var(--text-muted); margin-bottom: 0.5rem; }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
      gap: 0.8rem;
      margin-top: 0.65rem;
    }
    .grid h4 {
      margin: 0 0 0.4rem;
      font-size: 0.84rem;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-muted);
    }
    .panel {
      border: 1px solid var(--border);
      border-radius: 10px;
      background: #fafbf9;
      padding: 0.55rem 0.6rem;
      margin-bottom: 0.5rem;
    }
    .panel-title {
      display: flex;
      align-items: center;
      gap: 0.45rem;
      font-size: 0.83rem;
      margin-bottom: 0.4rem;
      color: var(--text-muted);
    }
    .schema-field-list, .field-tree {
      margin: 0;
      padding-left: 1.05rem;
    }
    .schema-field-list li, .field-tree li { margin: 0.22rem 0; }
    .field-line {
      display: inline-flex;
      gap: 0.34rem;
      align-items: baseline;
      font-size: 0.85rem;
    }
    .field-sep { color: var(--text-muted); }
    .field-type {
      color: #31433a;
      font-family: var(--mono);
      font-size: 0.78rem;
    }
    .field-description {
      color: var(--text-muted);
      font-size: 0.79rem;
      margin: 0.1rem 0 0.22rem 0;
    }
    .nested-label {
      margin-top: 0.2rem;
      color: var(--text-muted);
      font-size: 0.78rem;
      font-family: var(--mono);
    }
    .constraints {
      margin-left: 0.45rem;
      color: #6b7a72;
      font-size: 0.75rem;
      font-family: var(--mono);
    }
    .muted { color: var(--text-muted); font-size: 0.84rem; }
    .visibility { text-transform: capitalize; }
    .vis-public { color: #9a6a00; }
    .vis-authenticated { color: #0b7f66; }
    .vis-service { color: #7644ce; }
    .vis-unknown { color: var(--text-muted); }
    .hidden-by-search { display: none !important; }
    @media (max-width: 980px) {
      .layout { grid-template-columns: 1fr; }
      aside {
        position: static;
        height: auto;
        border-right: 0;
        border-bottom: 1px solid var(--border);
      }
      main { padding: 1rem; }
      .route-summary { display: none; }
    }
  </style>
</head>
<body>
  <div class="layout">
    <aside>
      <div class="brand">Commune API Docs</div>
      <div class="generated">Generated ${escapeHtml(manifest.generatedAt)}</div>
      <input id="search" class="search-box" type="search" placeholder="Search routes, events, types, fields">
      <div class="nav-block">
        <h4>Sections</h4>
        <div class="nav-links">
          <a href="#rest">REST Endpoints <span>${manifest.stats.totalRoutes}</span></a>
          <a href="#websocket">WebSocket Events <span>${manifest.stats.totalWsEvents}</span></a>
          <a href="#types">Types <span>${manifest.stats.totalTypes}</span></a>
        </div>
      </div>
      <div class="nav-block">
        <h4>Route Groups</h4>
        <div class="nav-links">${groupLinks}</div>
      </div>
    </aside>
    <main>
      <div class="heading">
        <div>
          <h1>API Reference</h1>
          <div class="subtitle">JSDoc-driven routes, WebSocket events, and nested type structures.</div>
        </div>
      </div>
      <div class="stats">
        <div class="stat"><div class="stat-value">${manifest.stats.totalRoutes}</div><div class="stat-label">REST Endpoints</div></div>
        <div class="stat"><div class="stat-value">${manifest.stats.totalWsEvents}</div><div class="stat-label">WebSocket Events</div></div>
        <div class="stat"><div class="stat-value">${manifest.stats.totalTypes}</div><div class="stat-label">Documented Types</div></div>
        <div class="stat"><div class="stat-value">${manifest.stats.publicRoutes}</div><div class="stat-label">Public Routes</div></div>
        <div class="stat"><div class="stat-value">${manifest.stats.authenticatedRoutes}</div><div class="stat-label">Authenticated Routes</div></div>
        <div class="stat"><div class="stat-value">${manifest.stats.serviceRoutes}</div><div class="stat-label">Service Routes</div></div>
      </div>

      <section id="rest" class="anchor-section">
        <h2>REST Endpoints</h2>
        ${routeCards}
      </section>

      <section id="websocket" class="anchor-section">
        <h2>WebSocket Events</h2>
        ${wsCards}
      </section>

      <section id="types" class="anchor-section">
        <h2>Types</h2>
        ${typeCards}
      </section>
    </main>
  </div>

  <script>
    (() => {
      const input = document.getElementById('search');
      const cards = Array.from(document.querySelectorAll('.searchable'));
      const applyFilter = () => {
        const query = (input.value || '').toLowerCase().trim();
        for (const card of cards) {
          const haystack = card.getAttribute('data-search') || '';
          const matches = !query || haystack.includes(query);
          card.classList.toggle('hidden-by-search', !matches);
        }
      };
      input.addEventListener('input', applyFilter);
      applyFilter();
    })();
  </script>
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

    case "type": {
      const typeName = args.slice(1).join(" ");
      if (!typeName) {
        console.error("Usage: bun run scripts/api-tool.ts type <TypeName>");
        process.exit(1);
      }
      console.log(formatType(manifest, typeName));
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
      console.error(
        "Available commands: list, show, ws, context, type, json, html",
      );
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
