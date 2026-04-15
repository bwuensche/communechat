// CLI-side permission bit helpers.
//
// The gateway stores role permissions as `bigint` and serializes them over
// the wire as decimal strings (see `apps/gateway/src/platform/serializers.ts`).
// The CLI needs the reverse direction — parse decimal strings into `bigint`
// so we can do bitwise ops, then format back to decimal before handing
// anything to `JSON.stringify` (which throws on raw BigInt).
//
// None of these helpers do I/O. They throw `CliError` so command handlers
// can let `runHandler` route the envelope automatically.

import {
  PERMISSION_CATALOG,
  PERMISSION_CATALOG_BY_KEY,
  type PermissionCatalogEntry,
} from "@commune/permissions";

import { CliError } from "./errors";

// 64-bit unsigned max — mirrors the gateway's contract in
// `packages/utils/src/validation.ts::permissionBitmapSchema`. Values above
// this overflow the PostgreSQL BIGINT column that stores role permissions.
const MAX_PERMISSION_BITMAP = (1n << 64n) - 1n;

/**
 * Parse a decimal permission bitmap string (as returned by the gateway) into
 * a `bigint`. Rejects garbage, negatives, fractional strings, and values
 * above 2^64-1 with `E_VALIDATION`.
 */
export function parsePermissionBits(value: string): bigint {
  if (typeof value !== "string" || value.length === 0) {
    throw new CliError({
      code: "E_VALIDATION",
      message: "Permission bitmap must be a non-empty decimal string",
    });
  }
  // BigInt() accepts optional leading `-` and "0x..." hex. We want
  // unsigned-decimal only, so pre-validate before handing off.
  if (!/^[0-9]+$/.test(value)) {
    throw new CliError({
      code: "E_VALIDATION",
      message: `Permission bitmap "${value}" is not an unsigned decimal integer`,
    });
  }
  let parsed: bigint;
  try {
    parsed = BigInt(value);
  } catch {
    // Unreachable given the regex above, but defensive is cheap.
    throw new CliError({
      code: "E_VALIDATION",
      message: `Permission bitmap "${value}" could not be parsed as BigInt`,
    });
  }
  if (parsed < 0n || parsed > MAX_PERMISSION_BITMAP) {
    throw new CliError({
      code: "E_VALIDATION",
      message: `Permission bitmap ${parsed} is outside the 64-bit unsigned range`,
    });
  }
  return parsed;
}

/**
 * Format a permission bitmap `bigint` as a decimal string, suitable for
 * placing into a JSON envelope body (which cannot serialize raw BigInt).
 */
export function formatPermissionBits(bits: bigint): string {
  return bits.toString();
}

/**
 * Decode a bitmap into the catalog entries it contains. This is a pure bit
 * filter — it does NOT implement the ADMINISTRATOR-grants-everything bypass
 * from `hasPermission`. That semantic check belongs on the permission-check
 * path, not on a structural decoder.
 */
export function decodePermissions(bits: bigint): PermissionCatalogEntry[] {
  return PERMISSION_CATALOG.filter((entry) => (bits & entry.bit) !== 0n);
}

/**
 * Resolve a list of catalog key names (e.g. `["UPLOAD_ARTIFACTS",
 * "VIEW_ARTIFACTS"]`) into the bitwise OR of their bits. Unknown names throw
 * `E_USAGE` so `--add`/`--remove` flag typos fail loudly instead of silently
 * contributing `0n`. Case-sensitive: `upload_artifacts` is rejected.
 */
export function resolvePermissionNames(names: readonly string[]): bigint {
  let acc = 0n;
  for (const name of names) {
    if (
      !Object.prototype.hasOwnProperty.call(PERMISSION_CATALOG_BY_KEY, name)
    ) {
      throw new CliError({
        code: "E_USAGE",
        message: `Unknown permission name: ${name}`,
        hint: "Run `commune-cli role permissions --describe 0` to see the full catalog (the envelope will list every key).",
      });
    }
    // Safe: the hasOwnProperty check above confirms the key exists and the
    // catalog is a frozen Record<Permission, PermissionCatalogEntry>.
    const entry =
      PERMISSION_CATALOG_BY_KEY[name as keyof typeof PERMISSION_CATALOG_BY_KEY];
    acc |= entry.bit;
  }
  return acc;
}
