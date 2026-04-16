// Error taxonomy for commune-cli.
//
// Every non-usage error thrown by the CLI is a CliError. The top-level
// dispatcher in `cli.ts` catches it, hands it to `output.writeError`, and
// exits with `err.exitCode`. Exit codes are stable across releases — see
// the table below — so agents can branch on the number without parsing
// strings.
//
// Exit code table (mirrored in README.md and the --help epilogue):
//   0 — success
//   1 — generic catch-all
//   2 — usage error (commander rejects flags)
//   3 — validation error (HTTP 400 / 422)
//   4 — auth error (HTTP 401 / 403, missing token)
//   5 — not found (HTTP 404)
//   6 — conflict (HTTP 409)
//   7 — rate limited (HTTP 429)
//   8 — network / transport failure
//   9 — server error (HTTP 5xx)
//  10 — gateway route-hash mismatch (standalone binary against a
//       gateway it was not built against; see Phase 4.1)

export type CliErrorCode =
  | "E_GENERIC"
  | "E_USAGE"
  | "E_VALIDATION"
  | "E_AUTH"
  | "E_NOT_FOUND"
  | "E_CONFLICT"
  | "E_RATE_LIMITED"
  | "E_NETWORK"
  | "E_SERVER"
  | "E_BOOTSTRAP"
  | "E_NOT_IMPLEMENTED"
  | "E_GATEWAY_VERSION_MISMATCH";

/**
 * Machine-readable retry suggestion attached to a failure envelope. Agents
 * parse `error.nextActions` instead of the prose `hint` string so retries
 * compose by construction (I13). The `command` string MUST resolve to a
 * real leaf command in the schema walker — enforced by
 * `next-actions-coverage.test.ts`.
 */
export interface CliNextAction {
  command: string;
  args?: Record<string, string | number | boolean>;
  docsRef?: string;
}

export interface CliErrorOptions {
  code: CliErrorCode;
  message: string;
  hint?: string;
  docs?: string;
  nextActions?: CliNextAction[];
  requestId?: string;
  exitCode?: number;
  cause?: unknown;
}

export class CliError extends Error {
  readonly code: CliErrorCode;
  readonly hint?: string;
  readonly docs?: string;
  readonly nextActions?: CliNextAction[];
  readonly requestId?: string;
  readonly exitCode: number;
  override readonly cause?: unknown;

  constructor(opts: CliErrorOptions) {
    super(opts.message);
    this.name = "CliError";
    this.code = opts.code;
    this.hint = opts.hint;
    this.docs = opts.docs;
    this.nextActions = opts.nextActions;
    this.requestId = opts.requestId;
    this.exitCode = opts.exitCode ?? EXIT_CODE_BY_ERROR_CODE[opts.code];
    this.cause = opts.cause;
  }
}

export const EXIT_CODE_BY_ERROR_CODE: Record<CliErrorCode, number> = {
  E_GENERIC: 1,
  E_USAGE: 2,
  E_VALIDATION: 3,
  E_AUTH: 4,
  E_NOT_FOUND: 5,
  E_CONFLICT: 6,
  E_RATE_LIMITED: 7,
  E_NETWORK: 8,
  E_SERVER: 9,
  E_BOOTSTRAP: 1,
  E_NOT_IMPLEMENTED: 1,
  E_GATEWAY_VERSION_MISMATCH: 10,
};

// Default structured next-action suggestions keyed off of error code.
// Commands may override by supplying their own `nextActions` on the CliError.
// An entry is intentionally omitted (vs []) when no generic retry exists —
// per-site guidance is the only honest answer for E_VALIDATION, E_USAGE, etc.
export const DEFAULT_NEXT_ACTIONS_BY_CODE: Partial<
  Record<CliErrorCode, CliNextAction[]>
> = {
  E_AUTH: [{ command: "commune-cli auth login", docsRef: "RECIPE_2" }],
  E_NETWORK: [{ command: "commune-cli doctor" }],
  E_GATEWAY_VERSION_MISMATCH: [
    { command: "commune-cli", args: { "allow-version-drift": true } },
  ],
};

// Default hint strings keyed off of error code. Commands may override by
// supplying their own `hint` in the CliError, but this is the floor.
export const DEFAULT_HINT_BY_CODE: Record<CliErrorCode, string | undefined> = {
  E_GENERIC: undefined,
  E_USAGE: "Run `commune-cli <command> --help` to see valid flags.",
  E_VALIDATION: "Check the flag values you passed — the server rejected them.",
  E_AUTH:
    "Run `commune-cli auth login` or set COMMUNE_TOKEN to a valid API token.",
  E_NOT_FOUND: "The requested resource does not exist. Check the ID.",
  E_CONFLICT:
    "A resource with that name/identity already exists. Use `list` to find it.",
  E_RATE_LIMITED: "You are being rate limited. Back off and try again shortly.",
  E_NETWORK:
    "Gateway is unreachable. Is it running? Check COMMUNE_API_URL or --url.",
  E_SERVER: "The gateway returned a 5xx. Check gateway logs.",
  E_BOOTSTRAP:
    "`dev bootstrap` aborted mid-flight. Re-run — it is idempotent — or pass --fresh to start over.",
  E_NOT_IMPLEMENTED: "This command is not implemented in the MVP.",
  E_GATEWAY_VERSION_MISMATCH:
    "This commune-cli binary was built against a different gateway route set. Install a matching version or pass --allow-version-drift / set COMMUNE_ALLOW_VERSION_DRIFT=1 to bypass (agents: only if you know the drift is benign).",
};

/**
 * Map an HTTP status code (already parsed off a fetch response) to the
 * canonical CLI error code. Used by the client wrapper when the server
 * returns a non-2xx without a structured body we can use.
 */
export function cliErrorCodeFromStatus(status: number): CliErrorCode {
  if (status >= 500) return "E_SERVER";
  if (status === 429) return "E_RATE_LIMITED";
  if (status === 409) return "E_CONFLICT";
  if (status === 404) return "E_NOT_FOUND";
  if (status === 401 || status === 403) return "E_AUTH";
  if (status === 400 || status === 422) return "E_VALIDATION";
  if (status >= 400) return "E_GENERIC";
  // 2xx should never reach here, but be safe.
  return "E_GENERIC";
}
