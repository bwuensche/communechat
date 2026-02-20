#!/usr/bin/env node
/**
 * Generate an interactive HTML report from Drizzle schema definitions.
 *
 * Usage:
 *   node --import tsx scripts/generate-db-schema-report.ts
 *     [--schema path]
 *     [--output path]
 *     [--snapshot path]
 */

import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

interface CommandLineArgs {
  schema: string;
  output: string;
  snapshot: string;
}

interface ColumnRef {
  table: string;
  column: string;
}

interface ColumnInfo {
  name: string;
  dataType: string;
  isArray: boolean;
  isNotNull: boolean;
  isPrimaryKey: boolean;
  isUnique: boolean;
  hasDefault: boolean;
  defaultValue?: string;
  references?: {
    toTable: string;
    toColumns: string[];
    onDelete?: string;
    onUpdate?: string;
  };
}

interface IndexInfo {
  name: string;
  kind: "index" | "unique" | "primary";
  columns: string[];
  where?: string;
}

interface ForeignKeyInfo {
  name?: string;
  fromTable: string;
  fromColumns: string[];
  toTable: string;
  toColumns: string[];
  onDelete?: string;
  onUpdate?: string;
  source: "column" | "table";
}

interface TableInfo {
  name: string;
  variable: string;
  schema: string;
  columns: ColumnInfo[];
  indexes: IndexInfo[];
  foreignKeys: ForeignKeyInfo[];
  primaryKeyColumns: string[];
}

interface Check {
  id: string;
  title: string;
  severity: "error" | "warning" | "info";
  table?: string;
  details: string;
  recommendation: string;
}

interface MigrationForeignKey {
  name?: string;
  tableFrom: string;
  tableTo: string;
  columnsFrom: string[];
  columnsTo: string[];
  onUpdate?: string;
  onDelete?: string;
}

interface MigrationIndexColumn {
  expression: string;
  isExpression: boolean;
}

interface MigrationIndex {
  name: string;
  isUnique: boolean;
  columns?: MigrationIndexColumn[];
}

interface MigrationTable {
  name: string;
  schema?: string;
  indexes?: Record<string, MigrationIndex>;
  columns?: Record<
    string,
    {
      name: string;
      primaryKey?: boolean;
      notNull?: boolean;
    }
  >;
  foreignKeys?: Record<string, MigrationForeignKey>;
  compositePrimaryKeys?: Record<
    string,
    {
      columns: string[];
      name?: string;
    }
  >;
}

interface MigrationSnapshot {
  version?: string;
  dialect?: string;
  tables?: Record<string, MigrationTable>;
}

interface MigrationSnapshotContext {
  path: string;
  status: "ok" | "missing" | "parse-error" | "invalid" | "disabled";
  snapshot?: MigrationSnapshot;
  error?: string;
}

interface SchemaReport {
  generatedAt: string;
  sourceFile: string;
  tables: TableInfo[];
  relations: ForeignKeyInfo[];
  checks: Check[];
  stats: {
    tableCount: number;
    relationCount: number;
    columnCount: number;
    indexCount: number;
  };
}

interface CallChain {
  base: ts.Expression;
  calls: ts.CallExpression[];
}

const DEFAULT_SCHEMA = path.join("packages", "db", "src", "schema.ts");
const DEFAULT_OUTPUT = path.join("scripts", "db-schema-report.html");
const DEFAULT_SNAPSHOT = path.join(
  "packages",
  "db",
  "migrations",
  "meta",
  "0000_snapshot.json",
);

function parseArgs(argv: string[]): CommandLineArgs {
  let schema = DEFAULT_SCHEMA;
  let output = DEFAULT_OUTPUT;
  let snapshot = DEFAULT_SNAPSHOT;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg) continue;

    if (arg === "--schema" && argv[i + 1]) {
      schema = argv[i + 1]!;
      i += 1;
      continue;
    }

    if (arg === "--output" && argv[i + 1]) {
      output = argv[i + 1]!;
      i += 1;
      continue;
    }

    if (arg === "--snapshot" && argv[i + 1]) {
      snapshot = argv[i + 1]!;
      i += 1;
      continue;
    }
  }

  return {
    schema: path.resolve(process.cwd(), schema),
    output: path.resolve(process.cwd(), output),
    snapshot: path.resolve(process.cwd(), snapshot),
  };
}

function normalizeTableName(entryKey: string, table?: MigrationTable): string {
  const fallback = entryKey.split(".").pop() || entryKey;
  const tableName = table?.name?.trim() || fallback;
  const schema = table?.schema?.trim();
  if (!schema || schema === "public") {
    return tableName;
  }
  return `${schema}.${tableName}`;
}

function normalizeFkAction(value: string | undefined): string {
  if (!value) return "no action";
  return value.trim().toLowerCase();
}

function compareStringArray(
  lhs: string[],
  rhs: string[],
): { missing: string[]; extra: string[] } {
  const lhsSet = new Set(lhs);
  const rhsSet = new Set(rhs);

  return {
    missing: [...lhsSet].filter((value) => !rhsSet.has(value)),
    extra: [...rhsSet].filter((value) => !lhsSet.has(value)),
  };
}

function normalizeName(value: string): string {
  return value.trim().toLowerCase();
}

function normalizeIndexIdentifier(value: string): string {
  return normalizeName(value.replace(/(^"|"$)/g, "").replaceAll("`", ""));
}

function buildIndexSignature(columns: string[], isUnique: boolean): string {
  const normalizedColumns = columns.map((column) =>
    normalizeIndexIdentifier(column),
  );
  return `${isUnique ? "unique" : "index"}:${normalizedColumns.join("|")}`;
}

function normalizeSnapshotIndexColumns(
  columns: MigrationIndexColumn[] = [],
): string[] {
  return columns
    .filter((column) => !column.isExpression && Boolean(column.expression))
    .map((column) => normalizeIndexIdentifier(column.expression));
}

function parseIndexColumnsForComparison(index: IndexInfo): string[] {
  return index.columns.map((column) => normalizeIndexIdentifier(column));
}

function buildIndexDisplayText(columns: string[], isUnique: boolean): string {
  return `${isUnique ? "UNIQUE" : "INDEX"}(${columns.join(", ")})`;
}

function buildSnapshotFkKey(
  fromTable: string,
  fromColumns: string[],
  toTable: string,
  toColumns: string[],
): string {
  return `${fromTable}=>${fromColumns.join("|")}=>${toTable}=>${toColumns.join("|")}`;
}

function loadMigrationSnapshot(snapshotPath: string): MigrationSnapshotContext {
  const resolved = path.resolve(process.cwd(), snapshotPath);

  if (!fs.existsSync(resolved)) {
    return {
      path: resolved,
      status: "missing",
      error: `Snapshot file not found: ${resolved}`,
    };
  }

  try {
    const raw = fs.readFileSync(resolved, "utf8");
    const parsed = JSON.parse(raw) as MigrationSnapshot;

    if (
      !parsed ||
      typeof parsed !== "object" ||
      !parsed.tables ||
      typeof parsed.tables !== "object"
    ) {
      return {
        path: resolved,
        status: "invalid",
        error: "Snapshot file is not in expected Drizzle snapshot format.",
      };
    }

    return {
      path: resolved,
      status: "ok",
      snapshot: parsed,
    };
  } catch (error) {
    return {
      path: resolved,
      status: "parse-error",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function normalizeSnapshotTableFkReference(
  fk: MigrationForeignKey,
  fromTable: string,
): MigrationForeignKey {
  return {
    ...fk,
    tableFrom: fromTable || fk.tableFrom,
    tableTo: fk.tableTo,
  };
}

function textInSource(node: ts.Node, sourceFile: ts.SourceFile): string {
  return node.getText(sourceFile);
}

function getNameFromPropertyName(name: ts.PropertyName): string | null {
  if (
    ts.isIdentifier(name) ||
    ts.isStringLiteral(name) ||
    ts.isNumericLiteral(name)
  ) {
    return name.text;
  }

  return null;
}

function getIdentifierText(node: ts.LeftHandSideExpression): string | null {
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) {
    return node.name.text;
  }
  return null;
}

function stringLiteralValue(node: ts.Node | undefined): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  if (node && ts.isIdentifier(node)) {
    return node.text;
  }
  return null;
}

function unwrapParens(node: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(node)
    ? unwrapParens(node.expression)
    : node;
}

function parseCallChain(expression: ts.Expression): CallChain {
  let current = unwrapParens(expression);
  const calls: ts.CallExpression[] = [];

  while (
    ts.isCallExpression(current) &&
    ts.isPropertyAccessExpression(current.expression)
  ) {
    calls.push(current);
    current = unwrapParens(current.expression.expression);
  }

  return {
    base: current,
    calls,
  };
}

function callName(call: ts.CallExpression): string {
  if (!ts.isPropertyAccessExpression(call.expression)) return "";
  return call.expression.name.text;
}

function methodStringArg(
  call: ts.CallExpression,
  sourceFile: ts.SourceFile,
): string | null {
  const firstArg = call.arguments[0];
  if (!firstArg) return null;
  const text = stringLiteralValue(firstArg);
  if (text !== null) return text;
  return textInSource(firstArg, sourceFile);
}

function parseOptionsObject(
  objectNode: ts.Expression | undefined,
  sourceFile: ts.SourceFile,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!objectNode || !ts.isObjectLiteralExpression(objectNode)) {
    return out;
  }

  for (const property of objectNode.properties) {
    if (!ts.isPropertyAssignment(property)) continue;
    const key = getNameFromPropertyName(property.name);
    if (!key) continue;
    const value = property.initializer;
    if (
      ts.isStringLiteral(value) ||
      ts.isNoSubstitutionTemplateLiteral(value)
    ) {
      out[key] = value.text;
    } else {
      out[key] = textInSource(value, sourceFile);
    }
  }

  return out;
}

function collectColumnRefs(
  expression: ts.Expression | undefined,
  tableAlias: string,
  tableVarToName: Map<string, string>,
  fallbackTable: string,
  sourceFile: ts.SourceFile,
): ColumnRef[] {
  const refs: ColumnRef[] = [];

  if (!expression) {
    return refs;
  }

  const node = unwrapParens(expression);

  if (ts.isArrayLiteralExpression(node)) {
    for (const element of node.elements) {
      if (ts.isExpression(element)) {
        refs.push(
          ...collectColumnRefs(
            element,
            tableAlias,
            tableVarToName,
            fallbackTable,
            sourceFile,
          ),
        );
      }
    }
    return refs;
  }

  if (ts.isPropertyAccessExpression(node)) {
    const segments: string[] = [];
    let current: ts.Expression = node;

    while (ts.isPropertyAccessExpression(current)) {
      segments.unshift(current.name.text);
      current = current.expression;
    }

    if (segments.length === 0 || !ts.isIdentifier(current)) {
      return refs;
    }

    const root = current.text;
    let tableName = root;

    if (root === tableAlias) {
      tableName = fallbackTable;
    } else if (tableVarToName.has(root)) {
      tableName = tableVarToName.get(root)!;
    }

    refs.push({
      table: tableName,
      column: segments[segments.length - 1]!,
    });

    return refs;
  }

  if (ts.isIdentifier(node)) {
    const tableName = tableVarToName.get(node.text);
    if (!tableName) return refs;
    refs.push({ table: tableName, column: node.text });
    return refs;
  }

  // Handle arrow function bodies like () => users.id
  if (ts.isArrowFunction(node)) {
    const body = node.body;
    if (ts.isParenthesizedExpression(body)) {
      return collectColumnRefs(
        body.expression,
        tableAlias,
        tableVarToName,
        fallbackTable,
        sourceFile,
      );
    }

    if (
      ts.isPropertyAccessExpression(body) ||
      ts.isArrayLiteralExpression(body) ||
      ts.isIdentifier(body)
    ) {
      return collectColumnRefs(
        body,
        tableAlias,
        tableVarToName,
        fallbackTable,
        sourceFile,
      );
    }
  }

  return refs;
}

function unique(values: string[]): string[] {
  return Array.from(new Set(values.filter((v) => v.length > 0)));
}

function parseColumnDefinition(
  columnName: string,
  init: ts.Expression,
  tableName: string,
  tableAlias: string,
  tableVarToName: Map<string, string>,
  sourceFile: ts.SourceFile,
): ColumnInfo | null {
  const chain = parseCallChain(init);
  const base = chain.base;

  if (!ts.isCallExpression(base) || !ts.isIdentifier(base.expression)) {
    return null;
  }

  const dataType = base.expression.text;
  const column: ColumnInfo = {
    name: columnName,
    dataType,
    isArray: false,
    isNotNull: false,
    isPrimaryKey: false,
    isUnique: false,
    hasDefault: false,
  };

  for (const call of chain.calls) {
    const name = callName(call);

    if (name === "notNull") column.isNotNull = true;
    if (name === "primaryKey") column.isPrimaryKey = true;
    if (name === "unique") column.isUnique = true;
    if (name === "array") column.isArray = true;
    if (
      name === "default" ||
      name === "defaultNow" ||
      name === "defaultRandom"
    ) {
      column.hasDefault = true;
      if (call.arguments[0]) {
        column.defaultValue = textInSource(call.arguments[0]!, sourceFile);
      }
    }

    if (name === "references") {
      const refArg = call.arguments[0];
      const optionsArg = call.arguments[1];
      const options = parseOptionsObject(optionsArg, sourceFile);
      const refs = collectColumnRefs(
        refArg,
        tableAlias,
        tableVarToName,
        tableName,
        sourceFile,
      );
      if (refs.length > 0) {
        column.references = {
          toTable: refs[0]!.table,
          toColumns: refs.slice(0, 1).map((r) => r.column),
          onDelete: options.onDelete,
          onUpdate: options.onUpdate,
        };
      }
    }
  }

  return column;
}

function parseIndexDefinition(
  expression: ts.Expression,
  tableName: string,
  tableAlias: string,
  tableVarToName: Map<string, string>,
  sourceFile: ts.SourceFile,
): IndexInfo | null {
  const chain = parseCallChain(expression);
  const base = chain.base;

  if (!ts.isCallExpression(base) || !ts.isIdentifier(base.expression)) {
    return null;
  }

  const kindName = base.expression.text;
  if (
    kindName !== "index" &&
    kindName !== "uniqueIndex" &&
    kindName !== "primaryKey"
  ) {
    return null;
  }

  const indexName =
    stringLiteralValue(base.arguments[0]) || `${tableName}_${kindName}`;
  let kind: IndexInfo["kind"] =
    kindName === "primaryKey"
      ? "primary"
      : kindName === "uniqueIndex"
        ? "unique"
        : "index";

  const indexArgs: string[] = [];

  const onCall = chain.calls.find((c) => callName(c) === "on");
  if (onCall) {
    for (const arg of onCall.arguments) {
      const refs = collectColumnRefs(
        arg,
        tableAlias,
        tableVarToName,
        tableName,
        sourceFile,
      );
      if (refs.length > 0) {
        indexArgs.push(...refs.map((r) => r.column));
      }
    }
  }

  if (kindName === "primaryKey" && indexArgs.length === 0) {
    const firstArg = base.arguments[0];
    if (firstArg && ts.isObjectLiteralExpression(firstArg)) {
      for (const property of firstArg.properties) {
        if (!ts.isPropertyAssignment(property)) continue;
        const key = getNameFromPropertyName(property.name);
        if (key !== "columns") continue;
        const arrayArg = property.initializer;
        if (ts.isArrayLiteralExpression(arrayArg)) {
          for (const element of arrayArg.elements) {
            const refs = collectColumnRefs(
              element,
              tableAlias,
              tableVarToName,
              tableName,
              sourceFile,
            );
            if (refs.length > 0) {
              indexArgs.push(...refs.map((r) => r.column));
            }
          }
        }
      }
    }
  }

  const whereCall = chain.calls.find((c) => callName(c) === "where");
  const whereValue = whereCall
    ? textInSource(whereCall.arguments[0]!, sourceFile)
    : undefined;

  return {
    name: indexName,
    kind,
    columns: unique(indexArgs),
    where: whereValue,
  };
}

function parseForeignKeyConstraint(
  expression: ts.Expression,
  tableName: string,
  tableAlias: string,
  sourceTableVarToName: Map<string, string>,
  sourceFile: ts.SourceFile,
): ForeignKeyInfo[] {
  const chain = parseCallChain(expression);
  const base = chain.base;
  const relations: ForeignKeyInfo[] = [];

  if (
    !ts.isCallExpression(base) ||
    !ts.isIdentifier(base.expression) ||
    base.expression.text !== "foreignKey"
  ) {
    return relations;
  }

  const firstArg = base.arguments[0];
  if (!firstArg || !ts.isObjectLiteralExpression(firstArg)) {
    return relations;
  }

  let fromRefs: ColumnRef[] = [];
  let toRefs: ColumnRef[] = [];
  let explicitForeignTable: string | undefined;

  for (const property of firstArg.properties) {
    if (!ts.isPropertyAssignment(property)) continue;
    const key = getNameFromPropertyName(property.name);
    if (!key) continue;
    if (key === "columns") {
      fromRefs = collectColumnRefs(
        property.initializer,
        tableAlias,
        sourceTableVarToName,
        tableName,
        sourceFile,
      );
    }
    if (key === "foreignColumns") {
      toRefs = collectColumnRefs(
        property.initializer,
        tableAlias,
        sourceTableVarToName,
        tableName,
        sourceFile,
      );
    }
    if (key === "foreignTable" && ts.isIdentifier(property.initializer)) {
      const mapped = sourceTableVarToName.get(property.initializer.text);
      explicitForeignTable = mapped || property.initializer.text;
    }
  }

  if (fromRefs.length === 0 || toRefs.length === 0) {
    return relations;
  }

  const options: Record<string, string> = {};
  const deleteCall = chain.calls.find((c) => callName(c) === "onDelete");
  const updateCall = chain.calls.find((c) => callName(c) === "onUpdate");
  if (deleteCall && deleteCall.arguments[0]) {
    options.onDelete =
      stringLiteralValue(deleteCall.arguments[0]) ||
      textInSource(deleteCall.arguments[0], sourceFile);
  }
  if (updateCall && updateCall.arguments[0]) {
    options.onUpdate =
      stringLiteralValue(updateCall.arguments[0]) ||
      textInSource(updateCall.arguments[0], sourceFile);
  }

  const foreignTable = explicitForeignTable || toRefs[0]!.table;
  relations.push({
    fromTable: tableName,
    fromColumns: unique(fromRefs.map((r) => r.column)),
    toTable: foreignTable,
    toColumns: unique(toRefs.map((r) => r.column)),
    onDelete: options.onDelete,
    onUpdate: options.onUpdate,
    source: "table",
  });

  return relations;
}

function parseTableDef(
  variableName: string,
  tableCall: ts.CallExpression,
  tableVarToName: Map<string, string>,
  sourceFile: ts.SourceFile,
): TableInfo | null {
  if (tableCall.arguments.length < 2) {
    return null;
  }

  const tableNameLiteral = tableCall.arguments[0];
  if (!ts.isStringLiteral(tableNameLiteral)) {
    return null;
  }

  const tableName = tableNameLiteral.text;
  const columnsArg = tableCall.arguments[1];
  const constraintsArg = tableCall.arguments[2];
  if (!ts.isObjectLiteralExpression(columnsArg)) {
    return null;
  }

  const tableAlias = "table";
  const table: TableInfo = {
    name: tableName,
    variable: variableName,
    schema: "public",
    columns: [],
    indexes: [],
    foreignKeys: [],
    primaryKeyColumns: [],
  };

  for (const property of columnsArg.properties) {
    if (!ts.isPropertyAssignment(property)) continue;
    const colName = getNameFromPropertyName(property.name);
    if (!colName) continue;
    const column = parseColumnDefinition(
      colName,
      property.initializer,
      tableName,
      tableAlias,
      tableVarToName,
      sourceFile,
    );
    if (!column) continue;
    table.columns.push(column);

    if (column.isPrimaryKey) {
      table.primaryKeyColumns.push(column.name);
    }

    if (column.references) {
      table.foreignKeys.push({
        fromTable: tableName,
        fromColumns: [column.name],
        toTable: column.references.toTable,
        toColumns: column.references.toColumns,
        onDelete: column.references.onDelete,
        onUpdate: column.references.onUpdate,
        source: "column",
      });
    }
  }

  if (constraintsArg && ts.isArrowFunction(constraintsArg)) {
    const callbackBody = constraintsArg.body;
    let constraintObject = callbackBody;
    if (ts.isBlock(callbackBody)) {
      const returnStatement = callbackBody.statements.find((statement) =>
        ts.isReturnStatement(statement),
      ) as ts.ReturnStatement | undefined;
      if (!returnStatement || !returnStatement.expression) {
        constraintObject = callbackBody;
      } else {
        constraintObject = returnStatement.expression;
      }
    }

    if (ts.isParenthesizedExpression(constraintObject)) {
      constraintObject = constraintObject.expression;
    }

    if (ts.isObjectLiteralExpression(constraintObject)) {
      for (const prop of constraintObject.properties) {
        if (!ts.isPropertyAssignment(prop)) continue;
        if (!ts.isIdentifier(prop.name) && !ts.isStringLiteral(prop.name))
          continue;

        const init = prop.initializer;
        const parsedIndex = parseIndexDefinition(
          init,
          tableName,
          tableAlias,
          tableVarToName,
          sourceFile,
        );
        if (parsedIndex) {
          if (parsedIndex.kind === "primary") {
            table.primaryKeyColumns.push(...parsedIndex.columns);
          }
          table.indexes.push(parsedIndex);
          continue;
        }

        const foreignKeys = parseForeignKeyConstraint(
          init,
          tableName,
          tableAlias,
          tableVarToName,
          sourceFile,
        );
        table.foreignKeys.push(...foreignKeys);
      }
    }
  }

  table.primaryKeyColumns = unique(table.primaryKeyColumns);
  table.columns = table.columns.sort((a, b) => a.name.localeCompare(b.name));
  table.indexes = table.indexes.sort((a, b) => a.name.localeCompare(b.name));
  return table;
}

function runAutomatedChecks(
  tables: TableInfo[],
  snapshotContext?: MigrationSnapshotContext,
): Check[] {
  const checks: Check[] = [];
  const tableMap = new Map(tables.map((table) => [table.name, table]));

  const relationIncoming = new Map<string, number>(
    tables.map((table) => [table.name, 0]),
  );
  const relationOutgoing = new Map<string, number>(
    tables.map((table) => [table.name, 0]),
  );

  let relationIndex = 0;
  const relationKeys = new Set<string>();

  for (const table of tables) {
    const tableColumns = new Set(table.columns.map((col) => col.name));
    if (tableColumns.size === 0) {
      checks.push({
        id: `table-${relationIndex++}`,
        title: `${table.name}: empty table definition`,
        severity: "error",
        table: table.name,
        details: "This table currently defines no columns.",
        recommendation:
          "Review schema.ts and ensure this table has at least one column, especially a primary key.",
      });
    }

    if (table.primaryKeyColumns.length === 0) {
      checks.push({
        id: `table-${relationIndex++}`,
        title: `${table.name}: no primary key`,
        severity: "error",
        table: table.name,
        details: "No primary key columns were discovered for this table.",
        recommendation:
          "Add a primary key via .primaryKey() on a column or a composite primaryKey(...) constraint.",
      });
    }

    const fkColumnsInIndexes = table.indexes.flatMap((idx) => idx.columns);

    for (const fk of table.foreignKeys) {
      const relKey = `${fk.fromTable}|${fk.fromColumns.join(",")}|${fk.toTable}|${fk.toColumns.join(",")}`;
      if (relationKeys.has(relKey)) {
        checks.push({
          id: `relation-${relationIndex++}`,
          title: `${fk.fromTable}: duplicate relation`,
          severity: "warning",
          table: fk.fromTable,
          details: `Duplicate relation detected for columns ${fk.fromColumns.join(",")} -> ${fk.toTable}.${fk.toColumns.join(",")}.`,
          recommendation:
            "Keep one definition path (either column-level references() or table-level foreignKey()) to avoid ambiguity.",
        });
      } else {
        relationKeys.add(relKey);
      }

      relationOutgoing.set(
        fk.fromTable,
        (relationOutgoing.get(fk.fromTable) || 0) + 1,
      );
      relationIncoming.set(
        fk.toTable,
        (relationIncoming.get(fk.toTable) || 0) + 1,
      );

      if (!tableMap.has(fk.toTable)) {
        checks.push({
          id: `relation-${relationIndex++}`,
          title: `${fk.fromTable}: dangling reference`,
          severity: "error",
          table: fk.fromTable,
          details: `Foreign key references unknown table '${fk.toTable}'.`,
          recommendation:
            "Fix the target table name or remove/rename the reference until both schema objects exist.",
        });
        continue;
      }

      const target = tableMap.get(fk.toTable);
      if (target && fk.toColumns.length > 0) {
        for (const column of fk.toColumns) {
          const exists = target.columns.find((c) => c.name === column);
          if (!exists) {
            checks.push({
              id: `relation-${relationIndex++}`,
              title: `${fk.fromTable}: invalid FK target column`,
              severity: "error",
              table: fk.fromTable,
              details: `Foreign key references missing column '${fk.toTable}.${column}'.`,
              recommendation:
                "Ensure the target column exists and is indexed or add a new migration if schema changed.",
            });
          }
        }
      }

      for (const column of fk.fromColumns) {
        if (!tableColumns.has(column)) {
          checks.push({
            id: `relation-${relationIndex++}`,
            title: `${fk.fromTable}: invalid FK source column`,
            severity: "error",
            table: fk.fromTable,
            details: `Foreign key declares source column '${column}' that is not defined on ${fk.fromTable}.`,
            recommendation:
              "Align your column-level references() call with actual columns in this table.",
          });
        }
      }

      if (fk.onDelete === undefined) {
        checks.push({
          id: `relation-${relationIndex++}`,
          title: `${fk.fromTable}: FK without DELETE policy`,
          severity: "warning",
          table: fk.fromTable,
          details: `Relation ${fk.fromColumns.join(",")} -> ${fk.toTable}.${fk.toColumns.join(",")} does not explicitly set onDelete behavior.`,
          recommendation:
            "Add an explicit onDelete rule (for example: cascade / set null) for predictable cleanup behavior.",
        });
      }

      const fkCovered = table.indexes.some((index) => {
        return fk.fromColumns.every((c) => index.columns.includes(c));
      });
      if (!fkCovered && fk.fromColumns.length > 0) {
        checks.push({
          id: `relation-${relationIndex++}`,
          title: `${fk.fromTable}: missing index for FK`,
          severity: "warning",
          table: fk.fromTable,
          details: `No index covers foreign key columns [${fk.fromColumns.join(", ")}].`,
          recommendation: `Create an index on ${table.name}(${fk.fromColumns.join(", ")}) to optimize joins and deletes.`,
        });
      }
    }

    const fkCount = table.foreignKeys.length;
    const allColumnsIndexed = table.columns
      .map((col) => col.name)
      .every((column) => fkColumnsInIndexes.includes(column));

    if (fkCount > 3 && allColumnsIndexed) {
      checks.push({
        id: `table-${relationIndex++}`,
        title: `${table.name}: broad FK fanout`,
        severity: "info",
        table: table.name,
        details: `${table.name} has ${fkCount} foreign key constraints, which is high for a single table.`,
        recommendation:
          "Verify this is intentional (for audit/metadata tables) and not an accidental denormalization.",
      });
    }
  }

  for (const table of tables) {
    const inCount = relationIncoming.get(table.name) ?? 0;
    const outCount = relationOutgoing.get(table.name) ?? 0;
    if (inCount + outCount === 0) {
      checks.push({
        id: `table-${relationIndex++}`,
        title: `${table.name}: isolated table`,
        severity: "info",
        table: table.name,
        details: "No foreign key relations are touching this table.",
        recommendation:
          "If isolated by design (e.g. enum/helper tables), keep this explicit; otherwise check FK coverage.",
      });
    }
  }

  if (!snapshotContext) {
    return checks;
  }

  const { status } = snapshotContext;
  if (
    status !== "ok" &&
    status !== "missing" &&
    status !== "parse-error" &&
    status !== "invalid"
  ) {
    return checks;
  }

  if (status === "missing") {
    checks.push({
      id: `snapshot-${relationIndex++}`,
      title: "Snapshot unavailable",
      severity: "warning",
      details: `Migration snapshot was not found at ${snapshotContext.path}.`,
      recommendation: `Use --snapshot to point to an existing Drizzle snapshot (default: ${DEFAULT_SNAPSHOT}) before running migration drift checks.`,
    });
    return checks;
  }

  if (status === "parse-error" || status === "invalid") {
    checks.push({
      id: `snapshot-${relationIndex++}`,
      title: "Snapshot validation failed",
      severity: "error",
      details: `Migration snapshot could not be parsed or read: ${snapshotContext.error}`,
      recommendation:
        "Regenerate or repair the snapshot file and re-run the report.",
    });
    return checks;
  }

  const snapshot = snapshotContext.snapshot;
  if (!snapshot) {
    checks.push({
      id: `snapshot-${relationIndex++}`,
      title: "Snapshot unavailable",
      severity: "warning",
      details:
        "Migration snapshot context was provided but no snapshot data was loaded.",
      recommendation:
        "Provide a readable snapshot path to enable schema-drift checks.",
    });
    return checks;
  }

  const snapshotTables = new Map<string, MigrationTable>();
  for (const [entryKey, table] of Object.entries(snapshot.tables || {})) {
    snapshotTables.set(normalizeTableName(entryKey, table), table);
  }

  const snapshotTableNames = [...snapshotTables.keys()];
  const dbTableNames = new Set(tables.map((table) => table.name));
  const snapshotTableSet = new Set(snapshotTableNames);

  for (const dbTableName of dbTableNames) {
    if (!snapshotTableSet.has(dbTableName)) {
      checks.push({
        id: `snapshot-${relationIndex++}`,
        title: `${dbTableName}: table missing from snapshot`,
        severity: "warning",
        table: dbTableName,
        details: `Table ${dbTableName} exists in schema.ts but is missing from migration snapshot.`,
        recommendation:
          "Add a migration for this table or align schema.ts with migration history.",
      });
    }
  }

  for (const snapshotTableName of snapshotTableSet) {
    if (!dbTableNames.has(snapshotTableName)) {
      checks.push({
        id: `snapshot-${relationIndex++}`,
        title: `${snapshotTableName}: table missing from schema.ts`,
        severity: "error",
        table: snapshotTableName,
        details: `Table ${snapshotTableName} exists in the snapshot but is no longer present in schema.ts.`,
        recommendation:
          "Review removals against migrations or remove stale snapshot entries via migration refresh.",
      });
    }
  }

  for (const dbTable of tables) {
    const snapshotTable = snapshotTables.get(dbTable.name);
    if (!snapshotTable) {
      continue;
    }

    const dbColumns = dbTable.columns.map((column) => column.name);
    const snapshotColumnNames = Object.keys(snapshotTable.columns || {}).sort();
    const dbColumnSet = new Set(dbColumns);
    const snapshotColumnSet = new Set(snapshotColumnNames);

    const missingInSnapshot = [...dbColumnSet].filter(
      (column) => !snapshotColumnSet.has(column),
    );
    const extraInSnapshot = [...snapshotColumnSet].filter(
      (column) => !dbColumnSet.has(column),
    );

    if (missingInSnapshot.length > 0) {
      checks.push({
        id: `snapshot-${relationIndex++}`,
        title: `${dbTable.name}: columns missing from snapshot`,
        severity: "warning",
        table: dbTable.name,
        details: `${dbTable.name} has columns not present in snapshot: ${missingInSnapshot.join(", ")}`,
        recommendation:
          "Regenerate migrations so snapshot includes newly added columns.",
      });
    }

    if (extraInSnapshot.length > 0) {
      checks.push({
        id: `snapshot-${relationIndex++}`,
        title: `${dbTable.name}: extra columns in snapshot`,
        severity: "error",
        table: dbTable.name,
        details: `${dbTable.name} snapshot contains columns not in schema.ts: ${extraInSnapshot.join(", ")}`,
        recommendation:
          "Check if schema.ts was partially removed or snapshot has stale/migrated columns.",
      });
    }

    const dbPkSet = new Set(dbTable.primaryKeyColumns);
    const snapshotPkSet = new Set(
      Object.entries(snapshotTable.columns || {})
        .filter(([, value]) => value.primaryKey)
        .map(([name]) => name),
    );

    for (const { columns } of Object.values(
      snapshotTable.compositePrimaryKeys || {},
    )) {
      for (const column of columns) {
        snapshotPkSet.add(column);
      }
    }

    const pkDiff = compareStringArray([...dbPkSet], [...snapshotPkSet]);
    if (pkDiff.missing.length > 0 || pkDiff.extra.length > 0) {
      checks.push({
        id: `snapshot-${relationIndex++}`,
        title: `${dbTable.name}: primary key drift`,
        severity: "error",
        table: dbTable.name,
        details: `Primary key mismatch. schema.ts: [${[...dbPkSet].sort().join(", ")}], snapshot: [${[...snapshotPkSet].sort().join(", ")}].`,
        recommendation:
          "Align primary key definitions and regenerate the migration snapshot.",
      });
    }

    const dbIndexes = dbTable.indexes
      .filter((index) => index.kind !== "primary")
      .map((index) => ({
        signature: buildIndexSignature(
          parseIndexColumnsForComparison(index),
          index.kind === "unique",
        ),
        columns: parseIndexColumnsForComparison(index),
        isUnique: index.kind === "unique",
        name: index.name,
      }))
      .filter((index) => index.columns.length > 0);

    const snapshotIndexes = Object.values(snapshotTable.indexes || {})
      .map((index) => {
        const normalizedColumns = normalizeSnapshotIndexColumns(
          index.columns || [],
        );
        return {
          signature: buildIndexSignature(normalizedColumns, index.isUnique),
          columns: normalizedColumns,
          isUnique: index.isUnique,
          name: index.name,
        };
      })
      .filter((index) => index.columns.length > 0);

    const dbIndexSignatures = new Set(
      dbIndexes.map((index) => index.signature),
    );
    const snapshotIndexSignatures = new Set(
      snapshotIndexes.map((index) => index.signature),
    );

    for (const dbIndex of dbIndexes) {
      if (!snapshotIndexSignatures.has(dbIndex.signature)) {
        checks.push({
          id: `snapshot-${relationIndex++}`,
          title: `${dbTable.name}: index missing from snapshot`,
          severity: "warning",
          table: dbTable.name,
          details: `Index ${dbIndex.name} (${buildIndexDisplayText(dbIndex.columns, dbIndex.isUnique)}) is defined in schema.ts but not found in migration snapshot.`,
          recommendation:
            "Run migration generation if the index was intentionally added, or align schema.ts so index definitions match the snapshot.",
        });
      }
    }

    for (const snapshotIndex of snapshotIndexes) {
      if (!dbIndexSignatures.has(snapshotIndex.signature)) {
        checks.push({
          id: `snapshot-${relationIndex++}`,
          title: `${dbTable.name}: extra snapshot index`,
          severity: "error",
          table: dbTable.name,
          details: `Snapshot index ${snapshotIndex.name} (${buildIndexDisplayText(snapshotIndex.columns, snapshotIndex.isUnique)}) exists in migration snapshot but is not in schema.ts.`,
          recommendation:
            "Update schema.ts if this index is still required, or refresh the snapshot after removing stale migration artifacts.",
        });
      }
    }
  }

  const dbFkByKey = new Map<string, ForeignKeyInfo>();
  for (const table of tables) {
    for (const fk of table.foreignKeys) {
      dbFkByKey.set(
        buildSnapshotFkKey(
          fk.fromTable,
          fk.fromColumns,
          fk.toTable,
          fk.toColumns,
        ),
        fk,
      );
    }
  }

  const snapshotFkByKey = new Map<string, MigrationForeignKey>();
  for (const table of Object.values(snapshot.tables || {})) {
    for (const fk of Object.values(table.foreignKeys || {})) {
      const normalized = normalizeSnapshotTableFkReference(fk, table.name);
      snapshotFkByKey.set(
        buildSnapshotFkKey(
          normalized.tableFrom,
          normalized.columnsFrom,
          normalized.tableTo,
          normalized.columnsTo,
        ),
        normalized,
      );
    }
  }

  for (const [fkKey, fk] of dbFkByKey.entries()) {
    if (!snapshotFkByKey.has(fkKey)) {
      checks.push({
        id: `snapshot-${relationIndex++}`,
        title: `${fk.fromTable}: FK missing in snapshot`,
        severity: "warning",
        table: fk.fromTable,
        details: `Foreign key ${fk.fromTable}.${fk.fromColumns.join(",")} -> ${fk.toTable}.${fk.toColumns.join(",")} is not present in migration snapshot.`,
        recommendation:
          "Generate migration for this relation and include it in the snapshot.",
      });
      continue;
    }

    const snapshotFk = snapshotFkByKey.get(fkKey);
    const snapshotDelete = normalizeFkAction(snapshotFk?.onDelete);
    const snapshotUpdate = normalizeFkAction(snapshotFk?.onUpdate);
    const schemaDelete = normalizeFkAction(fk.onDelete);
    const schemaUpdate = normalizeFkAction(fk.onUpdate);

    if (snapshotDelete !== schemaDelete || snapshotUpdate !== schemaUpdate) {
      checks.push({
        id: `snapshot-${relationIndex++}`,
        title: `${fk.fromTable}: FK action drift`,
        severity: "warning",
        table: fk.fromTable,
        details: `FK ${fk.fromTable}.${fk.fromColumns.join(",")} -> ${fk.toTable}.${fk.toColumns.join(",")} has migration actions onDelete/onUpdate = ${snapshotDelete}/${snapshotUpdate} but schema.ts has ${schemaDelete}/${schemaUpdate}.`,
        recommendation:
          "Keep FK actions in sync with migration snapshot definitions.",
      });
    }
  }

  for (const [snapshotFkKey, snapshotFk] of snapshotFkByKey.entries()) {
    if (!dbFkByKey.has(snapshotFkKey)) {
      checks.push({
        id: `snapshot-${relationIndex++}`,
        title: `${snapshotFk.tableFrom}: extra snapshot FK`,
        severity: "error",
        table: snapshotFk.tableFrom,
        details: `Snapshot has FK ${snapshotFk.tableFrom}.${snapshotFk.columnsFrom.join(",")} -> ${snapshotFk.tableTo}.${snapshotFk.columnsTo.join(",")} that is missing in schema.ts.`,
        recommendation:
          "Remove stale FK entries by refreshing migrations or restoring the corresponding schema definition.",
      });
    }
  }

  return checks;
}

function buildReport(
  filePath: string,
  snapshotContext?: MigrationSnapshotContext,
): SchemaReport {
  const sourceText = fs.readFileSync(filePath, "utf8");
  const sourceFile = ts.createSourceFile(
    filePath,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );

  const tableVarToName = new Map<string, string>();
  const declarations: Array<{ variableName: string; init: ts.CallExpression }> =
    [];

  for (const statement of sourceFile.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      const name = declaration.name;
      if (!ts.isIdentifier(name)) continue;
      if (!declaration.initializer) continue;
      if (!ts.isCallExpression(declaration.initializer)) continue;
      const init = declaration.initializer;
      if (
        !ts.isIdentifier(init.expression) ||
        init.expression.text !== "pgTable"
      )
        continue;
      const tableArg = init.arguments[0];
      if (ts.isStringLiteral(tableArg)) {
        tableVarToName.set(name.text, tableArg.text);
        declarations.push({ variableName: name.text, init });
      }
    }
  }

  const tables: TableInfo[] = [];
  const tableByName = new Map<string, TableInfo>();

  for (const declaration of declarations) {
    const parsed = parseTableDef(
      declaration.variableName,
      declaration.init,
      tableVarToName,
      sourceFile,
    );
    if (!parsed) continue;
    tables.push(parsed);
    tableByName.set(parsed.name, parsed);
  }

  const relations = unique(
    tables.flatMap((table) =>
      table.foreignKeys.map((relation) => JSON.stringify(relation)),
    ),
  ).map((item) => JSON.parse(item));

  const tableCount = tables.length;
  const relationCount = relations.length;
  const columnCount = tables.reduce(
    (sum, table) => sum + table.columns.length,
    0,
  );
  const indexCount = tables.reduce(
    (sum, table) => sum + table.indexes.length,
    0,
  );

  const checks = runAutomatedChecks(tables, snapshotContext);
  const sortedTables = tables.sort((a, b) => a.name.localeCompare(b.name));

  return {
    generatedAt: new Date().toISOString(),
    sourceFile: filePath,
    tables: sortedTables,
    relations,
    checks,
    stats: {
      tableCount,
      relationCount,
      columnCount,
      indexCount,
    },
  };
}

function generateHtml(report: SchemaReport, outputPath: string): string {
  const escaped = JSON.stringify(report)
    .replaceAll("</script>", "<\/script>")
    .replaceAll("<", "\\u003c");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Commune DB Schema Report</title>
  <style>
    :root {
      --bg-1: linear-gradient(135deg, #0f172a, #111827 55%, #1e1b4b);
      --card-bg: rgba(17, 24, 39, 0.92);
      --muted: #94a3b8;
      --text: #e2e8f0;
      --accent: #7c3aed;
      --accent-soft: rgba(124, 58, 237, 0.2);
      --ok: #22c55e;
      --warn: #f59e0b;
      --error: #ef4444;
      --info: #06b6d4;
      --border: rgba(148, 163, 184, 0.2);
      --chip: #0b1725;
    }

    * { box-sizing: border-box; }

    body {
      margin: 0;
      font-family: Inter, system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif;
      color: var(--text);
      background: var(--bg-1);
    }

    header {
      padding: 24px;
      border-bottom: 1px solid var(--border);
      background: rgba(2, 6, 23, 0.65);
      backdrop-filter: blur(4px);
    }

    h1 {
      margin: 0;
      letter-spacing: 0.3px;
      font-weight: 720;
      font-size: clamp(1.4rem, 2vw, 2rem);
    }

    .subtitle {
      margin-top: 6px;
      color: var(--muted);
      font-size: 0.95rem;
    }

    .layout {
      display: grid;
      gap: 12px;
      padding: 12px;
      max-width: 1400px;
      margin: 0 auto;
    }

    .stats {
      display: grid;
      gap: 12px;
      grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
    }

    .stat {
      padding: 12px;
      border-radius: 16px;
      border: 1px solid var(--border);
      background: var(--card-bg);
      box-shadow: 0 10px 40px rgba(2, 6, 23, 0.45);
    }

    .stat .label {
      color: var(--muted);
      font-size: 0.78rem;
      text-transform: uppercase;
      letter-spacing: 0.08em;
    }

    .stat .value {
      font-size: 1.65rem;
      font-weight: 700;
      margin-top: 4px;
    }

    .workspace {
      display: grid;
      grid-template-columns: 300px minmax(320px, 1fr);
      gap: 12px;
    }

    .panel {
      border: 1px solid var(--border);
      background: var(--card-bg);
      border-radius: 16px;
      overflow: hidden;
    }

    .panel header {
      padding: 10px 14px;
      border-bottom: 1px solid var(--border);
      font-weight: 650;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 0.95rem;
      background: rgba(2, 6, 23, 0.4);
    }

    .panel .content {
      padding: 12px;
    }

    .search {
      width: 100%;
      margin-bottom: 8px;
      border: 1px solid var(--border);
      border-radius: 12px;
      background: #0f172a;
      color: var(--text);
      padding: 10px;
      outline: none;
    }

    .table-item {
      border: 1px solid var(--border);
      background: rgba(15, 23, 42, 0.55);
      border-radius: 12px;
      padding: 8px;
      margin-bottom: 8px;
      cursor: pointer;
      transition: 120ms ease;
    }

    .table-item:hover {
      border-color: rgba(167, 139, 250, 0.75);
      background: rgba(76, 29, 149, 0.3);
    }

    .table-item.active {
      border-color: #a78bfa;
      box-shadow: inset 0 0 0 1px rgba(167, 139, 250, 0.45);
    }

    .table-item h3 {
      margin: 0;
      font-size: 0.95rem;
      display: flex;
      justify-content: space-between;
      gap: 10px;
    }

    .meta {
      margin-top: 6px;
      color: var(--muted);
      font-size: 0.78rem;
      display: flex;
      gap: 8px;
    }

    .chip {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      background: var(--chip);
      border: 1px solid rgba(148, 163, 184, 0.3);
      font-size: 0.72rem;
      white-space: nowrap;
    }

    #graph-panel {
      min-height: 620px;
      position: relative;
    }

    #graph {
      width: 100%;
      height: 620px;
      display: block;
      background:
        radial-gradient(circle at 10% 20%, rgba(99, 102, 241, 0.18), transparent 25%),
        radial-gradient(circle at 80% 10%, rgba(34, 211, 238, 0.16), transparent 28%),
        radial-gradient(circle at 35% 85%, rgba(124, 58, 237, 0.18), transparent 30%);
    }

    .toolbar {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
      margin-top: 8px;
    }

    .button {
      border: 1px solid var(--border);
      background: #0f172a;
      color: var(--text);
      border-radius: 10px;
      padding: 6px 10px;
      font-size: 0.82rem;
      cursor: pointer;
    }

    .button:hover {
      border-color: rgba(125, 211, 252, 0.5);
    }

    .details {
      max-height: 275px;
      overflow: auto;
      background: rgba(15, 23, 42, 0.6);
      margin-top: 10px;
      border-top: 1px solid var(--border);
      padding: 12px;
    }

    .checks {
      margin-top: 12px;
      padding: 0 12px 12px;
    }

    .check-list {
      display: grid;
      gap: 8px;
    }

    .check-item {
      border-radius: 12px;
      border: 1px solid var(--border);
      padding: 10px;
      background: rgba(15, 23, 42, 0.65);
    }

    .severity {
      display: inline-flex;
      font-size: 0.72rem;
      border-radius: 999px;
      padding: 2px 8px;
      text-transform: uppercase;
      letter-spacing: .05em;
      margin-right: 8px;
    }

    .severity.error { background: rgba(239,68,68,.17); color: var(--error); }
    .severity.warning { background: rgba(245,158,11,.14); color: var(--warn); }
    .severity.info { background: rgba(6,182,212,.15); color: var(--info); }

    .check-title {
      font-weight: 650;
      margin-bottom: 4px;
    }

    .check-detail {
      color: var(--muted);
      font-size: 0.9rem;
      margin-bottom: 4px;
    }

    .recommendation {
      font-size: 0.88rem;
      color: #d4d4d8;
    }

    .table-detail h2 {
      margin: 0 0 8px;
      font-size: 1.05rem;
    }

    .table-detail h3 {
      margin: 12px 0 6px;
      font-size: 0.9rem;
      color: #c4b5fd;
      text-transform: uppercase;
      letter-spacing: .07em;
    }

    .table-detail table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.82rem;
      margin-bottom: 8px;
    }

    .table-detail th,
    .table-detail td {
      text-align: left;
      border-bottom: 1px solid var(--border);
      padding: 5px 4px;
      vertical-align: top;
    }

    .tag {
      font-size: 0.7rem;
      color: #1f2937;
      padding: 1px 6px;
      background: #c4b5fd;
      border-radius: 999px;
      margin-right: 4px;
      display: inline-block;
    }

    .node {
      cursor: pointer;
      transition: opacity 0.2s ease;
    }

    .node rect {
      fill: rgba(15, 23, 42, 0.93);
      stroke: rgba(148, 163, 184, 0.45);
      stroke-width: 1.2;
      rx: 12;
      ry: 12;
    }

    .node text {
      fill: var(--text);
      font-size: 12px;
      font-weight: 650;
      pointer-events: none;
    }

    .node.dimmed {
      opacity: 0.3;
    }

    .edge {
      fill: none;
      stroke: rgba(148, 163, 184, 0.42);
      stroke-width: 1.4;
    }

    .edge.dimmed {
      opacity: 0.15;
    }

    .edge.highlight {
      stroke: #a78bfa;
      stroke-width: 2.2;
    }

    .hidden { display: none; }

    @media (max-width: 1040px) {
      .workspace {
        grid-template-columns: 1fr;
      }
      #graph {
        height: 520px;
      }
    }
  </style>
</head>
<body>
  <header>
    <h1>Commune Database Schema Report</h1>
    <div class="subtitle">Generated from <span id="source-file"></span> on <span id="generation-time"></span></div>
  </header>
  <div class="layout">
    <section class="stats" id="stats"></section>
    <section class="workspace">
      <section class="panel">
        <header>
          <span>Tables</span>
          <span id="table-count"></span>
        </header>
        <div class="content">
          <input id="table-search" class="search" placeholder="Search tables, columns, indexes..." />
          <div id="table-list"></div>
        </div>
      </section>
      <section class="panel" id="graph-panel">
        <header>
          <span>Relation graph</span>
          <div class="toolbar">
            <button id="focus-selected" class="button">Center selected</button>
            <button id="reset-graph" class="button">Reset layout</button>
            <button id="clear-filters" class="button">Show all</button>
          </div>
        </header>
        <svg id="graph" role="img" aria-label="Database relation graph"></svg>
        <div class="details" id="table-detail"></div>
      </section>
    </section>

    <section class="panel">
      <header>Automated checks and recommendations</header>
      <div class="checks" id="checks"></div>
    </section>
  </div>

  <script>
    const REPORT = ${escaped};

    const statsEl = document.getElementById("stats");
    const sourceEl = document.getElementById("source-file");
    const timeEl = document.getElementById("generation-time");
    const tableCountEl = document.getElementById("table-count");
    const tableListEl = document.getElementById("table-list");
    const tableSearchEl = document.getElementById("table-search");
    const graphEl = document.getElementById("graph");
    const detailEl = document.getElementById("table-detail");
    const checksEl = document.getElementById("checks");

    const focusBtn = document.getElementById("focus-selected");
    const resetBtn = document.getElementById("reset-graph");
    const clearBtn = document.getElementById("clear-filters");

    sourceEl.textContent = REPORT.sourceFile;
    timeEl.textContent = new Date(REPORT.generatedAt).toLocaleString();

    function stat(label, value) {
      const card = document.createElement("article");
      card.className = "stat";
      const a = document.createElement("div");
      a.className = "label";
      a.textContent = label;
      const b = document.createElement("div");
      b.className = "value";
      b.textContent = String(value);
      card.append(a, b);
      return card;
    }

    statsEl.append(
      stat("Tables", REPORT.stats.tableCount),
      stat("Relations", REPORT.stats.relationCount),
      stat("Columns", REPORT.stats.columnCount),
      stat("Indexes", REPORT.stats.indexCount),
    );

    const checks = REPORT.checks.slice().sort((a, b) => {
      const rank = { error: 0, warning: 1, info: 2 };
      const bySeverity = rank[a.severity] - rank[b.severity];
      if (bySeverity !== 0) return bySeverity;
      return a.table?.localeCompare(b.table || "") || 0;
    });

    function renderChecks() {
      checksEl.innerHTML = "";
      const wrapper = document.createElement("div");
      wrapper.className = "check-list";

      for (const item of checks) {
        const row = document.createElement("div");
        row.className = "check-item";

        const title = document.createElement("div");
        const sev = document.createElement("span");
        sev.className = "severity " + item.severity;
        sev.textContent = item.severity;
        title.className = "check-title";
        title.append(sev, item.title);

        const detail = document.createElement("div");
        detail.className = "check-detail";
        const location = item.table ? " [" + item.table + "] " : " ";
        detail.textContent = location + item.details;

        const rec = document.createElement("div");
        rec.className = "recommendation";
        rec.textContent = "Recommendation: " + item.recommendation;

        row.append(title, detail, rec);
        wrapper.append(row);
      }

      checksEl.append(wrapper);
    }

    renderChecks();

    const nodeMap = new Map();
    const relationByFrom = new Map();

    for (const table of REPORT.tables) {
      nodeMap.set(table.name, {
        ...table,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        in: 0,
        out: 0,
      });
    }

    for (const relation of REPORT.relations) {
      if (!nodeMap.has(relation.fromTable) || !nodeMap.has(relation.toTable)) {
        continue;
      }

      const from = nodeMap.get(relation.fromTable);
      const to = nodeMap.get(relation.toTable);
      from.out += 1;
      to.in += 1;

      if (!relationByFrom.has(relation.fromTable)) relationByFrom.set(relation.fromTable, []);
      relationByFrom.get(relation.fromTable).push(relation);
      if (!relationByFrom.has(relation.toTable)) relationByFrom.set(relation.toTable, []);
    }

    const palette = ["#a78bfa", "#38bdf8", "#4ade80", "#fb923c", "#f472b6", "#22d3ee", "#facc15", "#818cf8"];

    let filterTerm = "";
    let selectedTable = null;
    const root = graphEl.getBoundingClientRect();
    const width = Math.max(root.width, 300);
    const height = Math.max(root.height, 300);

    graphEl.setAttribute("viewBox", "0 0 " + width + " " + height);

    const svgNs = "http://www.w3.org/2000/svg";
    const defs = document.createElementNS(svgNs, "defs");
    const marker = document.createElementNS(svgNs, "marker");
    marker.setAttribute("id", "arrow");
    marker.setAttribute("viewBox", "0 0 12 12");
    marker.setAttribute("refX", "10");
    marker.setAttribute("refY", "6");
    marker.setAttribute("markerUnits", "strokeWidth");
    marker.setAttribute("markerWidth", "9");
    marker.setAttribute("markerHeight", "9");
    marker.setAttribute("orient", "auto");
    const path = document.createElementNS(svgNs, "path");
    path.setAttribute("d", "M2,2 L10,6 L2,10 L4,6 L2,2");
    path.setAttribute("fill", "#94a3b8");
    marker.append(path);
    defs.append(marker);

    const edgeLayer = document.createElementNS(svgNs, "g");
    const nodeLayer = document.createElementNS(svgNs, "g");

    function buildLayout(visibleNodes) {
      const nodes = visibleNodes.map((name) => nodeMap.get(name));
      const count = nodes.length || 1;
      const radius = Math.min(width, height) / 3;

      nodes.forEach((node, idx) => {
        const angle = (idx / count) * Math.PI * 2;
        node.x = width / 2 + Math.cos(angle) * radius * 0.7;
        node.y = height / 2 + Math.sin(angle) * radius * 0.7;
        node.vx = 0;
        node.vy = 0;
      });

      const visibleSet = new Set(visibleNodes);
      const edges = REPORT.relations.filter(
        (r) => visibleSet.has(r.fromTable) && visibleSet.has(r.toTable),
      );

      for (let step = 0; step < 700; step += 1) {
        for (let i = 0; i < nodes.length; i += 1) {
          const a = nodes[i];
          for (let j = i + 1; j < nodes.length; j += 1) {
            const b = nodes[j];
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const dist = Math.sqrt(dx * dx + dy * dy) + 0.01;
            const minDist = 140;
            if (dist < minDist) {
              const force = ((minDist - dist) / dist) * 0.08;
              a.vx -= force * dx;
              a.vy -= force * dy;
              b.vx += force * dx;
              b.vy += force * dy;
            }
          }
        }

        for (const edge of edges) {
          const from = nodeMap.get(edge.fromTable);
          const to = nodeMap.get(edge.toTable);
          if (!from || !to) continue;
          const dx = to.x - from.x;
          const dy = to.y - from.y;
          const dist = Math.sqrt(dx * dx + dy * dy) + 0.01;
          const target = 220;
          const force = (dist - target) * 0.0009;
          from.vx += force * dx;
          from.vy += force * dy;
          to.vx -= force * dx;
          to.vy -= force * dy;
        }

        for (const node of nodes) {
          node.vx *= 0.86;
          node.vy *= 0.86;
          node.x += node.vx;
          node.y += node.vy;
          node.x = Math.max(80, Math.min(width - 80, node.x));
          node.y = Math.max(40, Math.min(height - 40, node.y));
        }
      }
    }

    function buildVisibleNodeNames() {
      const rows = tableFilter(REPORT.tables, filterTerm);
      return rows.map((t) => t.name);
    }

    function tableFilter(tables, term) {
      const t = term.trim().toLowerCase();
      if (!t) return tables;

      return tables.filter((table) => {
        const tableText = table.name.toLowerCase();
        if (tableText.includes(t)) return true;
        if (table.columns.some((col) => col.name.toLowerCase().includes(t))) return true;
        if (table.indexes.some((idx) => idx.name.toLowerCase().includes(t))) return true;
        if (table.foreignKeys.some((fk) => fk.toTable.toLowerCase().includes(t))) return true;
        return false;
      });
    }

    function draw() {
      const visible = buildVisibleNodeNames();
      const visibleSet = new Set(visible);

      while (graphEl.firstChild) graphEl.removeChild(graphEl.firstChild);
      graphEl.append(defs);
      graphEl.append(edgeLayer);
      graphEl.append(nodeLayer);

      edgeLayer.innerHTML = "";
      nodeLayer.innerHTML = "";

      const edges = REPORT.relations.filter(
        (edge) => visibleSet.has(edge.fromTable) && visibleSet.has(edge.toTable),
      );

      for (const edge of edges) {
        const from = nodeMap.get(edge.fromTable);
        const to = nodeMap.get(edge.toTable);
        if (!from || !to) continue;

        const line = document.createElementNS(svgNs, "path");
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const midX = (from.x + to.x) / 2 - dy * 0.08;
        const midY = (from.y + to.y) / 2 + dx * 0.08;
        line.setAttribute("class", "edge");
        line.setAttribute("marker-end", "url(#arrow)");
        line.setAttribute("data-key", edge.fromTable + "::" + edge.toTable);
        const label = edge.fromColumns.join(", ") + " -> " + edge.toTable + "." + edge.toColumns.join(", ");
        line.setAttribute(
          "d",
          "M " + from.x + " " + from.y + " Q " + midX + " " + midY + " " + to.x + " " + to.y,
        );
        line.setAttribute("title", label);
        edgeLayer.append(line);
      }

      for (let i = 0; i < visible.length; i += 1) {
        const name = visible[i];
        const table = nodeMap.get(name);
        if (!table) continue;

        const group = document.createElementNS(svgNs, "g");
        group.setAttribute("class", "node");
        group.setAttribute("data-table", table.name);

        const boxWidth = Math.max(190, table.name.length * 8 + 70);
        const boxHeight = 44;

        const rect = document.createElementNS(svgNs, "rect");
        rect.setAttribute("width", String(boxWidth));
        rect.setAttribute("height", String(boxHeight));
        rect.setAttribute("x", String(table.x - boxWidth / 2));
        rect.setAttribute("y", String(table.y - boxHeight / 2));
        const total = table.in + table.out;
        rect.setAttribute("fill", palette[i % palette.length] + "22");
        rect.setAttribute("stroke", palette[i % palette.length]);
        group.append(rect);

        const title = document.createElementNS(svgNs, "text");
        title.setAttribute("x", String(table.x));
        title.setAttribute("y", String(table.y - 2));
        title.setAttribute("text-anchor", "middle");
        title.textContent = table.name;

        const sub = document.createElementNS(svgNs, "text");
        sub.setAttribute("x", String(table.x));
        sub.setAttribute("y", String(table.y + 13));
        sub.setAttribute("text-anchor", "middle");
        sub.setAttribute("fill", "#a5b4fc");
        sub.setAttribute("font-size", "10");
        sub.textContent = table.columns.length + " cols · " + total + " refs";

        group.append(title, sub);
        group.setAttribute("transform", "translate(" + (table.x - table.x) + ", " + (table.y - table.y) + ")");
        group.style.pointerEvents = "auto";

        group.addEventListener("click", () => {
          selectedTable = table.name;
          highlightRelated(table.name);
          renderTableDetail(table.name);
          updateTableListHighlight(table.name);
        });

        const drag = { active: false, offsetX: 0, offsetY: 0 };
        group.addEventListener("pointerdown", (evt) => {
          evt.preventDefault();
          drag.active = true;
          drag.offsetX = evt.clientX - table.x;
          drag.offsetY = evt.clientY - table.y;
          group.setPointerCapture(evt.pointerId);
        });

        group.addEventListener("pointermove", (evt) => {
          if (!drag.active) return;
          const rect = graphEl.getBoundingClientRect();
          table.x = evt.clientX - rect.left;
          table.y = evt.clientY - rect.top;
          draw();
          highlightRelated(selectedTable);
        });

        group.addEventListener("pointerup", (evt) => {
          drag.active = false;
          group.releasePointerCapture(evt.pointerId);
        });

        group.addEventListener("pointerleave", () => {
          drag.active = false;
        });

        nodeLayer.append(group);
      }

      applyHighlights();
    }

    function renderTableList() {
      const filtered = tableFilter(REPORT.tables, filterTerm);
      tableListEl.innerHTML = "";
      tableCountEl.textContent = filtered.length + " shown";

      const fragment = document.createDocumentFragment();
      for (const table of filtered) {
        const item = document.createElement("article");
        item.className = "table-item";
        item.dataset.table = table.name;
        if (selectedTable === table.name) item.classList.add("active");

        const heading = document.createElement("h3");
        const name = document.createElement("span");
        name.textContent = table.name;
        const count = document.createElement("span");
        count.className = "chip";
        count.textContent = table.columns.length + " cols";
        heading.append(name, count);

        const meta = document.createElement("div");
        meta.className = "meta";
        const refs = nodeMap.get(table.name);
        meta.innerHTML =
          '<span class="chip">PK ' +
          table.primaryKeyColumns.length +
          '</span><span class="chip">R ' +
          (refs.in + refs.out) +
          '</span><span class="chip">IDX ' +
          table.indexes.length +
          "</span>";

        item.append(heading, meta);

        item.addEventListener("click", () => {
          selectedTable = table.name;
          renderTableDetail(table.name);
          highlightRelated(table.name);
          renderTableList();
        });

        fragment.append(item);
      }

      tableListEl.append(fragment);
    }

    function renderTableDetail(name) {
      if (!name) {
        detailEl.innerHTML = "<p>Click a table to inspect columns, indexes, and relations.</p>";
        return;
      }
      const table = REPORT.tables.find((t) => t.name === name);
      if (!table) return;
      const refsIn = REPORT.relations.filter((rel) => rel.toTable === name);
      const refsOut = REPORT.relations.filter((rel) => rel.fromTable === name);
      const colData = table.columns
        .map(
          (col) =>
            "<tr><td>" +
              col.name +
              "</td><td>" +
              col.dataType +
              "</td><td>" +
              (col.isPrimaryKey ? "PK" : "") +
              "</td><td>" +
              (col.isUnique ? "U" : "") +
              "</td><td>" +
              (col.isNotNull ? "NN" : "") +
              "</td><td>" +
              (col.isArray ? "[]" : "") +
              "</td><td>" +
              (col.hasDefault ? col.defaultValue || "yes" : "no") +
              "</td></tr>",
        )
        .join("");

      const indexData = table.indexes
        .map(
          (idx) =>
            "<li>" +
            idx.kind.toUpperCase() +
            " " +
            idx.name +
            " (" +
            idx.columns.join(", ") +
            ")" +
            (idx.where ? " where " + idx.where : "") +
            "</li>",
        )
        .join("");

      const inData = refsIn
        .map(
          (rel) =>
            "<li>" +
            rel.fromTable +
            "." +
            rel.fromColumns.join(",") +
            " -> " +
            rel.toTable +
            "." +
            rel.toColumns.join(",") +
            " (" +
            rel.source +
            ")</li>",
        )
        .join("");

      const outData = refsOut
        .map(
          (rel) =>
            "<li>" +
            rel.fromTable +
            "." +
            rel.fromColumns.join(",") +
            " -> " +
            rel.toTable +
            "." +
            rel.toColumns.join(",") +
            " (" +
            rel.source +
            ")</li>",
        )
        .join("");

      detailEl.innerHTML =
        '<div class="table-detail">' +
        "<h2>" +
        table.name +
        "</h2>" +
        '<div class="meta"><span class="chip">variable ' +
        table.variable +
        '</span><span class="chip">schema ' +
        table.schema +
        '</span><span class="chip">' +
        table.columns.length +
        " columns</span></div>" +
        "<h3>Primary key</h3>" +
        "<div>" +
        (table.primaryKeyColumns.length ? table.primaryKeyColumns.join(", ") : "Not defined") +
        "</div>" +
        "<h3>Columns</h3>" +
        "<table>" +
        "<tr><th>name</th><th>type</th><th>PK</th><th>U</th><th>NN</th><th>arr</th><th>default</th></tr>" +
        colData +
        "</table>" +
        "<h3>Indexes</h3>" +
        "<ul>" +
        (indexData || "<li>No indexes in schema() block.</li>") +
        "</ul>" +
        "<h3>Incoming relations</h3>" +
        "<ul>" +
        (inData || "<li>None</li>") +
        "</ul>" +
        "<h3>Outgoing relations</h3>" +
        "<ul>" +
        (outData || "<li>None</li>") +
        "</ul>" +
        "</div>";
    }

    function highlightRelated(tableName) {
      const target = tableName;
      const visible = buildVisibleNodeNames();
      const visibleSet = new Set(visible);

      for (const edge of edgeLayer.querySelectorAll(".edge")) {
        edge.classList.add("dimmed");
      }

      for (const node of nodeLayer.querySelectorAll(".node")) {
        node.classList.add("dimmed");
      }

      if (!target) {
        applyHighlights();
        return;
      }

      const related = new Set([target]);
      for (const rel of REPORT.relations) {
        if (!visibleSet.has(rel.fromTable) || !visibleSet.has(rel.toTable)) continue;
        if (rel.fromTable === target) related.add(rel.toTable);
        if (rel.toTable === target) related.add(rel.fromTable);
      }

      for (const node of nodeLayer.querySelectorAll(".node")) {
        const name = node.getAttribute("data-table");
        if (!name) continue;
        if (related.has(name)) node.classList.remove("dimmed");
      }

      for (const rel of edgeLayer.querySelectorAll(".edge")) {
        const parts = rel.getAttribute("data-key")?.split("::") || [];
        const [from, to] = parts;
        if (!from || !to) continue;
        if (from === target || to === target || (related.has(from) && related.has(to))) {
          rel.classList.remove("dimmed");
          rel.classList.add("highlight");
        }
      }
    }

    function applyHighlights() {
      for (const edge of edgeLayer.querySelectorAll(".edge")) {
        edge.classList.remove("dimmed", "highlight");
      }
      for (const node of nodeLayer.querySelectorAll(".node")) {
        node.classList.remove("dimmed");
      }
    }

    function updateTableListHighlight(name) {
      const items = tableListEl.querySelectorAll(".table-item");
      for (const item of items) {
        if (item.getAttribute("data-table") === name) {
          item.classList.add("active");
        } else {
          item.classList.remove("active");
        }
      }
    }

    function rerenderAll() {
      buildLayout(buildVisibleNodeNames());
      draw();
      renderTableList();
      if (selectedTable) {
        renderTableDetail(selectedTable);
        highlightRelated(selectedTable);
      } else {
        detailEl.innerHTML = "<p>Click a table to inspect columns, indexes, and relations.</p>";
      }
    }

    tableSearchEl.addEventListener("input", () => {
      filterTerm = tableSearchEl.value || "";
      if (!selectedTable || !buildVisibleNodeNames().includes(selectedTable)) {
        selectedTable = null;
      }
      rerenderAll();
    });

    clearBtn.addEventListener("click", () => {
      filterTerm = "";
      tableSearchEl.value = "";
      selectedTable = null;
      rerenderAll();
    });

    resetBtn.addEventListener("click", () => {
      selectedTable = null;
      detailEl.innerHTML = "<p>Click a table to inspect columns, indexes, and relations.</p>";
      rerenderAll();
    });

    focusBtn.addEventListener("click", () => {
      if (!selectedTable) return;
      const node = nodeMap.get(selectedTable);
      if (!node) return;
      node.x = width / 2;
      node.y = height / 2;
      const neighbors = [
        ...REPORT.relations.filter((rel) => rel.fromTable === selectedTable).map((rel) => rel.toTable),
        ...REPORT.relations.filter((rel) => rel.toTable === selectedTable).map((rel) => rel.fromTable),
      ];
      const ring = 170;
      const visibleNeighbors = neighbors.filter((name) => nodeMap.has(name));
      visibleNeighbors.forEach((nName, index) => {
        const angle = (index / Math.max(1, visibleNeighbors.length)) * 2 * Math.PI;
        const target = nodeMap.get(nName);
        if (!target) return;
        target.x = node.x + Math.cos(angle) * ring;
        target.y = node.y + Math.sin(angle) * ring;
      });
      buildLayout(buildVisibleNodeNames());
      draw();
      highlightRelated(selectedTable);
    });

    window.addEventListener("resize", () => {
      const bounds = graphEl.getBoundingClientRect();
      graphEl.setAttribute(
        "viewBox",
        "0 0 " + Math.max(bounds.width, 300) + " " + Math.max(bounds.height, 300),
      );
      rerenderAll();
    });

    rerenderAll();
    detailEl.innerHTML = "<p>Click a table to inspect columns, indexes, and relations.</p>";
  </script>
</body>
</html>`;
}

function run() {
  const args = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(args.schema)) {
    console.error(`Schema file not found: ${args.schema}`);
    process.exit(1);
  }

  const snapshotContext = loadMigrationSnapshot(args.snapshot);
  const report = buildReport(args.schema, snapshotContext);
  const html = generateHtml(report, args.output);

  fs.mkdirSync(path.dirname(args.output), { recursive: true });
  fs.writeFileSync(args.output, html, "utf8");

  const totalChecks = report.checks.length;
  const warningCount = report.checks.filter(
    (c) => c.severity === "warning",
  ).length;
  const errorCount = report.checks.filter((c) => c.severity === "error").length;

  console.log(`Schema report generated: ${args.output}`);
  console.log(`Tables: ${report.stats.tableCount}`);
  console.log(`Relations: ${report.stats.relationCount}`);
  console.log(
    `Checks: ${totalChecks} (${errorCount} errors, ${warningCount} warnings)`,
  );
}

run();
