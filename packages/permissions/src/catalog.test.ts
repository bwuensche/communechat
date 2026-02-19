import { describe, expect, it } from "vitest";
import { Permissions } from "@commune/types";

import {
  PERMISSION_CATALOG,
  PERMISSION_CATALOG_BY_KEY,
  getConfigurablePermissionsForScope,
  serializePermissionCatalog,
} from "./catalog";

describe("permission catalog", () => {
  it("contains exactly one entry per permission bit", () => {
    expect(PERMISSION_CATALOG).toHaveLength(Object.keys(Permissions).length);

    const keys = new Set(PERMISSION_CATALOG.map((entry) => entry.key));
    expect(keys.size).toBe(PERMISSION_CATALOG.length);
  });

  it("maps every catalog entry to the expected bit value", () => {
    for (const entry of PERMISSION_CATALOG) {
      expect(entry.bit).toBe(Permissions[entry.key]);
      expect(PERMISSION_CATALOG_BY_KEY[entry.key]).toEqual(entry);
    }
  });

  it("serializes bigint permission bits for transport", () => {
    const serialized = serializePermissionCatalog();
    expect(serialized).toHaveLength(PERMISSION_CATALOG.length);
    expect(typeof serialized[0]?.bit).toBe("string");
  });

  it("returns configurable permissions for channel scope", () => {
    const channelPermissions = getConfigurablePermissionsForScope("channel");
    expect(channelPermissions.length).toBeGreaterThan(0);
    expect(
      channelPermissions.some((entry) => entry.key === "SEND_MESSAGES"),
    ).toBe(true);
  });
});
