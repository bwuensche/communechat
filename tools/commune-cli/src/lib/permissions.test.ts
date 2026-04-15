import { describe, it, expect } from "vitest";
import { PERMISSION_CATALOG_BY_KEY } from "@commune/permissions";

import {
  parsePermissionBits,
  formatPermissionBits,
  decodePermissions,
  resolvePermissionNames,
} from "./permissions";

// ===========================================================================
// parsePermissionBits
// ===========================================================================

describe("parsePermissionBits", () => {
  it("parses '0' as 0n", () => {
    expect(parsePermissionBits("0")).toBe(0n);
  });

  it("parses a decimal string containing multiple permission bits", () => {
    const upload = PERMISSION_CATALOG_BY_KEY.UPLOAD_ARTIFACTS.bit;
    const view = PERMISSION_CATALOG_BY_KEY.VIEW_ARTIFACTS.bit;
    const combined = upload | view;
    expect(parsePermissionBits(combined.toString())).toBe(combined);
  });

  it("parses the full 2^64-1 upper bound", () => {
    const max = (1n << 64n) - 1n;
    expect(parsePermissionBits(max.toString())).toBe(max);
  });

  it("throws E_VALIDATION on non-numeric garbage", () => {
    expect(() => parsePermissionBits("not-a-number")).toThrowError(
      expect.objectContaining({ code: "E_VALIDATION", exitCode: 3 }),
    );
  });

  it("throws E_VALIDATION on empty string", () => {
    expect(() => parsePermissionBits("")).toThrowError(
      expect.objectContaining({ code: "E_VALIDATION", exitCode: 3 }),
    );
  });

  it("throws E_VALIDATION on negative values (signed is not a permission)", () => {
    expect(() => parsePermissionBits("-1")).toThrowError(
      expect.objectContaining({ code: "E_VALIDATION", exitCode: 3 }),
    );
  });

  it("throws E_VALIDATION on values above 2^64-1 (overflows storage)", () => {
    const over = (1n << 64n).toString();
    expect(() => parsePermissionBits(over)).toThrowError(
      expect.objectContaining({ code: "E_VALIDATION", exitCode: 3 }),
    );
  });

  it("rejects decimals with fractional parts", () => {
    expect(() => parsePermissionBits("1.5")).toThrowError(
      expect.objectContaining({ code: "E_VALIDATION" }),
    );
  });
});

// ===========================================================================
// formatPermissionBits
// ===========================================================================

describe("formatPermissionBits", () => {
  it("formats 0n as '0'", () => {
    expect(formatPermissionBits(0n)).toBe("0");
  });

  it("round-trips through parsePermissionBits", () => {
    const bits = PERMISSION_CATALOG_BY_KEY.MANAGE_ROLES.bit;
    expect(parsePermissionBits(formatPermissionBits(bits))).toBe(bits);
  });

  it("formats 2^64-1 without scientific notation or sign", () => {
    const max = (1n << 64n) - 1n;
    const formatted = formatPermissionBits(max);
    expect(formatted).toBe(max.toString());
    expect(formatted).not.toMatch(/[eE]/);
    expect(formatted).not.toContain("-");
  });
});

// ===========================================================================
// decodePermissions
// ===========================================================================

describe("decodePermissions", () => {
  it("returns an empty array for 0n", () => {
    expect(decodePermissions(0n)).toEqual([]);
  });

  it("returns exactly one entry for a single-bit value", () => {
    const bits = PERMISSION_CATALOG_BY_KEY.UPLOAD_ARTIFACTS.bit;
    const decoded = decodePermissions(bits);
    expect(decoded).toHaveLength(1);
    expect(decoded[0]?.key).toBe("UPLOAD_ARTIFACTS");
  });

  it("returns multiple entries for a composite bitmask", () => {
    const bits =
      PERMISSION_CATALOG_BY_KEY.VIEW_ARTIFACTS.bit |
      PERMISSION_CATALOG_BY_KEY.UPLOAD_ARTIFACTS.bit |
      PERMISSION_CATALOG_BY_KEY.MANAGE_ROLES.bit;
    const keys = decodePermissions(bits).map((e) => e.key);
    expect(keys).toEqual(
      expect.arrayContaining([
        "VIEW_ARTIFACTS",
        "UPLOAD_ARTIFACTS",
        "MANAGE_ROLES",
      ]),
    );
    expect(keys).toHaveLength(3);
  });

  it("ignores bits that don't map to any permission (future-proof)", () => {
    // Bit 63 is currently unused in the catalog. Setting it must not produce
    // a synthetic entry and must not fail — decode is a filter, not a lookup.
    const unusedBit = 1n << 63n;
    const upload = PERMISSION_CATALOG_BY_KEY.UPLOAD_ARTIFACTS.bit;
    const decoded = decodePermissions(unusedBit | upload);
    expect(decoded.map((e) => e.key)).toEqual(["UPLOAD_ARTIFACTS"]);
  });

  it("ADMINISTRATOR as a standalone bit decodes to exactly one entry (not the implied bypass set)", () => {
    // decodePermissions is a literal bit decoder — NOT a semantic "what can
    // this user do" check. ADMINISTRATOR grants everything at permission-
    // check time (hasPermission), but decodePermissions reports only the
    // bits actually set in the mask.
    const bits = PERMISSION_CATALOG_BY_KEY.ADMINISTRATOR.bit;
    const decoded = decodePermissions(bits);
    expect(decoded).toHaveLength(1);
    expect(decoded[0]?.key).toBe("ADMINISTRATOR");
  });
});

// ===========================================================================
// resolvePermissionNames
// ===========================================================================

describe("resolvePermissionNames", () => {
  it("resolves an empty array to 0n", () => {
    expect(resolvePermissionNames([])).toBe(0n);
  });

  it("resolves a single name to its bit value", () => {
    const bits = resolvePermissionNames(["UPLOAD_ARTIFACTS"]);
    expect(bits).toBe(PERMISSION_CATALOG_BY_KEY.UPLOAD_ARTIFACTS.bit);
  });

  it("resolves multiple names to the bitwise OR", () => {
    const bits = resolvePermissionNames(["VIEW_ARTIFACTS", "UPLOAD_ARTIFACTS"]);
    const expected =
      PERMISSION_CATALOG_BY_KEY.VIEW_ARTIFACTS.bit |
      PERMISSION_CATALOG_BY_KEY.UPLOAD_ARTIFACTS.bit;
    expect(bits).toBe(expected);
  });

  it("is idempotent against duplicates", () => {
    const once = resolvePermissionNames(["UPLOAD_ARTIFACTS"]);
    const twice = resolvePermissionNames([
      "UPLOAD_ARTIFACTS",
      "UPLOAD_ARTIFACTS",
    ]);
    expect(twice).toBe(once);
  });

  it("throws E_USAGE on an unknown name (fail closed, never silently 0)", () => {
    expect(() => resolvePermissionNames(["SUPERPOWER"])).toThrowError(
      expect.objectContaining({ code: "E_USAGE", exitCode: 2 }),
    );
  });

  it("throws E_USAGE on a mix of known and unknown names (atomic: rejects the batch)", () => {
    expect(() =>
      resolvePermissionNames(["UPLOAD_ARTIFACTS", "SUPERPOWER"]),
    ).toThrowError(expect.objectContaining({ code: "E_USAGE" }));
  });

  it("is case-sensitive — 'upload_artifacts' is rejected to avoid ambiguity", () => {
    expect(() => resolvePermissionNames(["upload_artifacts"])).toThrowError(
      expect.objectContaining({ code: "E_USAGE" }),
    );
  });
});
