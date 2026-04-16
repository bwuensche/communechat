// Output contract for commune-cli.
//
// This file is the ONLY place in the CLI that is allowed to write to
// process.stdout / process.stderr directly. Every other module expresses
// results by returning values or throwing a `CliError`, and lets the top-level
// dispatcher call into here.
//
// Envelope shapes:
//
//   success:     { ok: true, data, requestId?, warnings: [] }
//   error:       { ok: false, error: { code, message, hint?, docs?, nextActions? }, requestId? }
//   stream item: { ok: true, seq, data, requestId? }
//   stream done: { ok: true, done: true, seq, count, requestId? }
//
// Rendering mode is decided by a single predicate: if stdout is a TTY AND the
// caller did not pass --json, render pretty. Otherwise emit line-delimited
// JSON envelopes. Mode is never allowed to change the *shape* of data, only
// the serialization — agents always get the same underlying fields.
//
// Progress events for long-running ops are emitted on stderr as NDJSON. Stderr
// is reserved for progress/diagnostics so the primary stream on stdout stays
// clean for piping and jq-ing. `--quiet` suppresses stderr progress entirely.

import {
  CliError,
  DEFAULT_HINT_BY_CODE,
  DEFAULT_NEXT_ACTIONS_BY_CODE,
  type CliNextAction,
} from "./errors";

/**
 * Runtime-wide output preferences. Set once by the top-level dispatcher from
 * commander globals (--json, --quiet) and read everywhere thereafter.
 */
export interface OutputPreferences {
  json: boolean;
  quiet: boolean;
}

let prefs: OutputPreferences = { json: false, quiet: false };

export function setOutputPreferences(next: Partial<OutputPreferences>): void {
  prefs = { ...prefs, ...next };
}

export function getOutputPreferences(): OutputPreferences {
  return { ...prefs };
}

/**
 * Decide whether to render pretty or JSON. Separated out so tests can stub
 * the TTY check without monkey-patching process.stdout.
 */
function shouldRenderPretty(stream: NodeJS.WriteStream): boolean {
  if (prefs.json) return false;
  return Boolean(stream.isTTY);
}

// ---------------------------------------------------------------------------
// Envelope shapes (exported for tests and type sharing).
// ---------------------------------------------------------------------------

export interface SuccessEnvelope<T = unknown> {
  ok: true;
  data: T;
  requestId?: string;
  warnings: string[];
}

export interface ErrorEnvelope {
  ok: false;
  error: {
    code: string;
    message: string;
    hint?: string;
    docs?: string;
    nextActions?: CliNextAction[];
  };
  requestId?: string;
}

export interface StreamItemEnvelope<T = unknown> {
  ok: true;
  seq: number;
  data: T;
  requestId?: string;
}

export interface StreamDoneEnvelope {
  ok: true;
  done: true;
  seq: number;
  count: number;
  requestId?: string;
}

export interface ProgressEvent {
  step: string;
  status: "started" | "ok" | "skipped" | "failed";
  // Additional context (e.g., which resource was touched) — free-form.
  details?: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Writers. These are the only direct stdout/stderr writes in the package.
// ---------------------------------------------------------------------------

/**
 * Write raw text to stdout without envelope wrapping. Used exclusively by
 * `completion <shell>` — the output is a shell script that must be
 * source-able, not JSON. This is a deliberate exception to I11.
 */
export function writeRaw(text: string): void {
  process.stdout.write(text);
}

function writeStdoutLine(line: string): void {
  process.stdout.write(line + "\n");
}

function writeStderrLine(line: string): void {
  process.stderr.write(line + "\n");
}

// ---------------------------------------------------------------------------
// Success / error envelopes.
// ---------------------------------------------------------------------------

export function writeSuccess<T>(
  data: T,
  opts: { requestId?: string; warnings?: string[] } = {},
): void {
  const envelope: SuccessEnvelope<T> = {
    ok: true,
    data,
    ...(opts.requestId ? { requestId: opts.requestId } : {}),
    warnings: opts.warnings ?? [],
  };

  if (shouldRenderPretty(process.stdout)) {
    renderPrettySuccess(envelope);
  } else {
    writeStdoutLine(JSON.stringify(envelope));
  }
}

export function writeError(err: CliError | Error): void {
  // Normalize into CliError shape.
  const cli =
    err instanceof CliError
      ? err
      : new CliError({
          code: "E_GENERIC",
          message: err.message || String(err),
        });

  const nextActions = cli.nextActions ?? DEFAULT_NEXT_ACTIONS_BY_CODE[cli.code];
  const envelope: ErrorEnvelope = {
    ok: false,
    error: {
      code: cli.code,
      message: cli.message,
      ...(cli.hint || DEFAULT_HINT_BY_CODE[cli.code]
        ? { hint: cli.hint ?? DEFAULT_HINT_BY_CODE[cli.code]! }
        : {}),
      ...(cli.docs ? { docs: cli.docs } : {}),
      ...(nextActions && nextActions.length > 0 ? { nextActions } : {}),
    },
    ...(cli.requestId ? { requestId: cli.requestId } : {}),
  };

  if (shouldRenderPretty(process.stdout)) {
    renderPrettyError(envelope);
  } else {
    writeStdoutLine(JSON.stringify(envelope));
  }
}

// ---------------------------------------------------------------------------
// Streaming (NDJSON on stdout).
// ---------------------------------------------------------------------------

function emitStreamItem<T>(item: T, seq: number, pretty: boolean): void {
  const envelope: StreamItemEnvelope<T> = { ok: true, seq, data: item };
  if (pretty) {
    renderPrettyStreamItem(envelope);
  } else {
    writeStdoutLine(JSON.stringify(envelope));
  }
}

function emitStreamDone(
  count: number,
  requestId: string | undefined,
  pretty: boolean,
): void {
  const done: StreamDoneEnvelope = {
    ok: true,
    done: true,
    seq: count,
    count,
    ...(requestId ? { requestId } : {}),
  };
  if (pretty) {
    writeStdoutLine(`-- ${count} item${count === 1 ? "" : "s"} --`);
  } else {
    writeStdoutLine(JSON.stringify(done));
  }
}

export function writeStream<T>(
  items: Iterable<T>,
  opts: { requestId?: string } = {},
): void {
  const pretty = shouldRenderPretty(process.stdout);
  let count = 0;
  for (const item of items) {
    emitStreamItem(item, count, pretty);
    count++;
  }
  emitStreamDone(count, opts.requestId, pretty);
}

/**
 * Async variant of `writeStream` for long-lived streaming sources.
 * Emits the `done` envelope after the `for await` loop exits — callers
 * should NOT emit their own.
 */
export async function writeAsyncStream<T>(
  items: AsyncIterable<T>,
  opts: { requestId?: string } = {},
): Promise<{ count: number }> {
  const pretty = shouldRenderPretty(process.stdout);
  let count = 0;
  for await (const item of items) {
    emitStreamItem(item, count, pretty);
    count++;
  }
  emitStreamDone(count, opts.requestId, pretty);
  return { count };
}

// ---------------------------------------------------------------------------
// Progress events on stderr (suppressed by --quiet).
// ---------------------------------------------------------------------------

export function writeProgress(event: ProgressEvent): void {
  if (prefs.quiet) return;
  writeStderrLine(JSON.stringify(event));
}

/**
 * Emit a single warning line to stderr. Used for one-off operator notices
 * like the `--allow-version-drift` bypass advisory. Plain text, not an
 * envelope — callers should pass a short human-readable sentence. Suppressed
 * by `--quiet`.
 */
export function writeWarning(message: string): void {
  if (prefs.quiet) return;
  writeStderrLine(`warning: ${message}`);
}

// ---------------------------------------------------------------------------
// Debug diagnostics on stderr (--debug / --trace). Suppressed by --quiet.
// ---------------------------------------------------------------------------

export interface DebugEnvelope {
  type: "debug:request" | "debug:response";
  data: Record<string, unknown>;
}

/**
 * Emit a debug diagnostic line to stderr as NDJSON.
 * Follows the same convention as `writeProgress` — stderr-only, one JSON
 * object per line, suppressed by `--quiet`.
 */
export function emitDebug(
  type: DebugEnvelope["type"],
  data: Record<string, unknown>,
): void {
  if (prefs.quiet) return;
  const envelope: DebugEnvelope = { type, data };
  writeStderrLine(JSON.stringify(envelope));
}

// ---------------------------------------------------------------------------
// Pretty renderers. Kept intentionally lightweight — no heavy deps.
// ---------------------------------------------------------------------------

function renderPrettySuccess(env: SuccessEnvelope<unknown>): void {
  writeStdoutLine("OK");
  renderValue(env.data, 2);
  if (env.requestId) {
    writeStdoutLine(`(request ${env.requestId})`);
  }
  if (env.warnings.length > 0) {
    writeStdoutLine("warnings:");
    for (const w of env.warnings) writeStdoutLine("  - " + w);
  }
}

function renderPrettyError(env: ErrorEnvelope): void {
  const red = (s: string) => (process.stdout.isTTY ? `\x1b[31m${s}\x1b[0m` : s);
  writeStdoutLine(red(`ERROR [${env.error.code}] ${env.error.message}`));
  if (env.error.hint) {
    writeStdoutLine(`  hint: ${env.error.hint}`);
  } else if (env.error.nextActions && env.error.nextActions[0]) {
    writeStdoutLine(`  try: ${formatNextAction(env.error.nextActions[0])}`);
  }
  if (env.error.docs) writeStdoutLine(`  docs: ${env.error.docs}`);
  if (env.requestId) writeStdoutLine(`  request: ${env.requestId}`);
}

/**
 * Render a `CliNextAction` as a copyable command string for the human TTY
 * path. The JSON envelope still carries the structured form — this is
 * display-only (see DESIGN §2 P1, I11).
 */
function formatNextAction(action: CliNextAction): string {
  if (!action.args || Object.keys(action.args).length === 0) {
    return action.command;
  }
  const flags = Object.entries(action.args)
    .map(([k, v]) => {
      if (typeof v === "boolean") return v ? `--${k}` : "";
      return `--${k} ${JSON.stringify(v)}`;
    })
    .filter(Boolean)
    .join(" ");
  return `${action.command} ${flags}`.trim();
}

function renderPrettyStreamItem(env: StreamItemEnvelope<unknown>): void {
  writeStdoutLine(`#${env.seq}`);
  renderValue(env.data, 2);
}

/**
 * Recursive "key: value" renderer. Arrays of objects with common keys are
 * rendered as simple ASCII tables (one row per entry). Everything else is
 * printed as indented key/value pairs with nested objects indented further.
 */
function renderValue(value: unknown, indent: number): void {
  const pad = " ".repeat(indent);
  if (value === null || value === undefined) {
    writeStdoutLine(pad + "(null)");
    return;
  }
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    writeStdoutLine(pad + String(value));
    return;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) {
      writeStdoutLine(pad + "(empty)");
      return;
    }
    const allObjects = value.every(
      (v) => v !== null && typeof v === "object" && !Array.isArray(v),
    );
    if (allObjects) {
      renderTable(value as Array<Record<string, unknown>>, indent);
      return;
    }
    for (const item of value) {
      renderValue(item, indent);
    }
    return;
  }
  if (typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (
        v !== null &&
        typeof v === "object" &&
        !(v instanceof Date) &&
        Object.keys(v).length > 0
      ) {
        writeStdoutLine(pad + k + ":");
        renderValue(v, indent + 2);
      } else {
        writeStdoutLine(pad + k + ": " + formatScalar(v));
      }
    }
    return;
  }
  writeStdoutLine(pad + String(value));
}

function formatScalar(value: unknown): string {
  if (value === null || value === undefined) return "(null)";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function renderTable(
  rows: Array<Record<string, unknown>>,
  indent: number,
): void {
  // Collect the union of keys, preserving first-seen order.
  const keys: string[] = [];
  for (const row of rows) {
    for (const k of Object.keys(row)) {
      if (!keys.includes(k)) keys.push(k);
    }
  }
  if (keys.length === 0) return;

  // Compute column widths.
  const widths: Record<string, number> = {};
  for (const k of keys) widths[k] = k.length;
  for (const row of rows) {
    for (const k of keys) {
      const text = formatScalar(row[k]);
      const w = text.length;
      const current = widths[k] ?? 0;
      if (w > current) widths[k] = w;
    }
  }

  const pad = " ".repeat(indent);
  const header = keys.map((k) => k.padEnd(widths[k] ?? 0)).join("  ");
  writeStdoutLine(pad + header);
  writeStdoutLine(pad + keys.map((k) => "-".repeat(widths[k] ?? 0)).join("  "));
  for (const row of rows) {
    const line = keys
      .map((k) => formatScalar(row[k]).padEnd(widths[k] ?? 0))
      .join("  ");
    writeStdoutLine(pad + line);
  }
}
