import {
  DEFAULT_PERMISSIONS,
  Permissions,
  type Permission,
} from "@commune/types";

export type PermissionScope = "global" | "server" | "channel" | "category";

export interface PermissionCatalogDefinition {
  key: Permission;
  label: string;
  description: string;
  group: string;
  groupOrder: number;
  order: number;
  scopes: PermissionScope[];
  configurableScopes: PermissionScope[];
}

export interface PermissionCatalogEntry extends PermissionCatalogDefinition {
  bit: bigint;
  bitIndex: number;
  configurable: boolean;
  defaultEnabled: boolean;
}

export interface SerializedPermissionCatalogEntry extends Omit<
  PermissionCatalogEntry,
  "bit"
> {
  bit: string;
}

const PERMISSION_CATALOG_DEFINITIONS: PermissionCatalogDefinition[] = [
  {
    key: "VIEW_CHANNELS",
    label: "View Channels",
    description: "Allows members to view channels",
    group: "General",
    groupOrder: 1,
    order: 1,
    scopes: ["server", "channel"],
    configurableScopes: ["server", "channel"],
  },
  {
    key: "MANAGE_CHANNELS",
    label: "Manage Channels",
    description: "Allows members to create, edit, and delete channels",
    group: "General",
    groupOrder: 1,
    order: 2,
    scopes: ["server"],
    configurableScopes: ["server"],
  },
  {
    key: "MANAGE_ROLES",
    label: "Manage Roles",
    description: "Allows members to create, edit, and delete roles",
    group: "General",
    groupOrder: 1,
    order: 3,
    scopes: ["server"],
    configurableScopes: ["server"],
  },
  {
    key: "MANAGE_SERVER",
    label: "Manage Server",
    description: "Allows members to change server settings",
    group: "General",
    groupOrder: 1,
    order: 4,
    scopes: ["server"],
    configurableScopes: ["server"],
  },
  {
    key: "SEND_MESSAGES",
    label: "Send Messages",
    description: "Allows members to send messages in text channels",
    group: "Text Channels",
    groupOrder: 2,
    order: 1,
    scopes: ["server", "channel"],
    configurableScopes: ["server", "channel"],
  },
  {
    key: "MANAGE_MESSAGES",
    label: "Manage Messages",
    description: "Allows members to delete messages from other users",
    group: "Text Channels",
    groupOrder: 2,
    order: 2,
    scopes: ["server", "channel"],
    configurableScopes: ["server", "channel"],
  },
  {
    key: "EMBED_LINKS",
    label: "Embed Links",
    description: "Allows links to show previews",
    group: "Text Channels",
    groupOrder: 2,
    order: 3,
    scopes: ["server", "channel"],
    configurableScopes: ["server", "channel"],
  },
  {
    key: "ATTACH_FILES",
    label: "Attach Files",
    description: "Allows members to upload files",
    group: "Text Channels",
    groupOrder: 2,
    order: 4,
    scopes: ["server", "channel"],
    configurableScopes: ["server", "channel"],
  },
  {
    key: "MENTION_EVERYONE",
    label: "Mention Everyone",
    description: "Allows members to use @everyone and @here",
    group: "Text Channels",
    groupOrder: 2,
    order: 5,
    scopes: ["server", "channel"],
    configurableScopes: ["server", "channel"],
  },
  {
    key: "ADD_REACTIONS",
    label: "Add Reactions",
    description: "Allows members to add reactions to messages",
    group: "Text Channels",
    groupOrder: 2,
    order: 6,
    scopes: ["server", "channel"],
    configurableScopes: ["server", "channel"],
  },
  {
    key: "CONNECT",
    label: "Connect",
    description: "Allows members to join voice channels",
    group: "Voice Channels",
    groupOrder: 3,
    order: 1,
    scopes: ["server", "channel"],
    configurableScopes: ["server", "channel"],
  },
  {
    key: "SPEAK",
    label: "Speak",
    description: "Allows members to speak in voice channels",
    group: "Voice Channels",
    groupOrder: 3,
    order: 2,
    scopes: ["server", "channel"],
    configurableScopes: ["server", "channel"],
  },
  {
    key: "MUTE_MEMBERS",
    label: "Mute Members",
    description: "Allows members to mute others in voice channels",
    group: "Voice Channels",
    groupOrder: 3,
    order: 3,
    scopes: ["server", "channel"],
    configurableScopes: ["server", "channel"],
  },
  {
    key: "DEAFEN_MEMBERS",
    label: "Deafen Members",
    description: "Allows members to deafen others in voice channels",
    group: "Voice Channels",
    groupOrder: 3,
    order: 4,
    scopes: ["server", "channel"],
    configurableScopes: ["server", "channel"],
  },
  {
    key: "MOVE_MEMBERS",
    label: "Move Members",
    description: "Allows members to move others between voice channels",
    group: "Voice Channels",
    groupOrder: 3,
    order: 5,
    scopes: ["server", "channel"],
    configurableScopes: ["server", "channel"],
  },
  {
    key: "USE_SOUNDBOARD",
    label: "Use Soundboard",
    description: "Allows members to play sounds from the soundboard",
    group: "Voice Channels",
    groupOrder: 3,
    order: 6,
    scopes: ["server", "channel"],
    configurableScopes: ["server", "channel"],
  },
  {
    key: "MANAGE_SOUNDBOARD",
    label: "Manage Soundboard",
    description: "Allows members to upload and delete soundboard sounds",
    group: "Voice Channels",
    groupOrder: 3,
    order: 7,
    scopes: ["server"],
    configurableScopes: ["server"],
  },
  {
    key: "ADMINISTRATOR",
    label: "Administrator",
    description: "Grants all permissions and bypasses channel overrides",
    group: "Administration",
    groupOrder: 4,
    order: 1,
    scopes: ["server", "channel"],
    configurableScopes: ["server"],
  },
  {
    key: "BAN_MEMBERS",
    label: "Ban Members",
    description: "Allows members to ban users from the server",
    group: "Administration",
    groupOrder: 4,
    order: 2,
    scopes: ["server"],
    configurableScopes: ["server"],
  },
  {
    key: "KICK_MEMBERS",
    label: "Kick Members",
    description: "Allows members to kick users from the server",
    group: "Administration",
    groupOrder: 4,
    order: 3,
    scopes: ["server"],
    configurableScopes: ["server"],
  },
  {
    key: "VIEW_AUDIT_LOG",
    label: "View Audit Log",
    description: "Allows members to view the server audit log",
    group: "Administration",
    groupOrder: 4,
    order: 4,
    scopes: ["server"],
    configurableScopes: ["server"],
  },
  {
    key: "USE_VISUAL_EFFECTS",
    label: "Use Visual Effects",
    description:
      "Allows members to send visual effects (fireworks, confetti, etc.) to the channel",
    group: "Fun",
    groupOrder: 5,
    order: 1,
    scopes: ["server", "channel"],
    configurableScopes: ["server", "channel"],
  },
  {
    key: "VIEW_ARTIFACTS",
    label: "View Artifacts",
    description: "Allows members to view artifacts in channels",
    group: "Artifacts",
    groupOrder: 6,
    order: 1,
    scopes: ["server", "channel", "category"],
    configurableScopes: ["server", "channel", "category"],
  },
  {
    key: "UPLOAD_ARTIFACTS",
    label: "Upload Artifacts",
    description: "Allows members to create and upload artifacts",
    group: "Artifacts",
    groupOrder: 6,
    order: 2,
    scopes: ["server", "channel", "category"],
    configurableScopes: ["server", "channel", "category"],
  },
  {
    // F063: Artifact Editor. Auto-granted at migration 0047 wherever UPLOAD_ARTIFACTS is held.
    // The artifact's author always has an implicit fallback grant regardless of this bit.
    key: "EDIT_ARTIFACTS",
    label: "Edit Artifacts",
    description:
      "Allows members to edit any artifact (title, summary, content, metadata). Authors can always edit their own artifacts even without this bit.",
    group: "Artifacts",
    groupOrder: 6,
    order: 3,
    scopes: ["server", "channel", "category"],
    configurableScopes: ["server", "channel", "category"],
  },
  {
    key: "MANAGE_ARTIFACTS",
    label: "Manage Artifacts",
    description: "Allows members to delete any artifact, not just their own",
    group: "Artifacts",
    groupOrder: 6,
    order: 4,
    scopes: ["server", "channel", "category"],
    configurableScopes: ["server", "channel", "category"],
  },
  // F060: Agent governance permissions
  {
    key: "MANAGE_AGENTS",
    label: "Manage Agents",
    description:
      "Allows members to create, update, and delete any agent in the server",
    group: "Agents",
    groupOrder: 7,
    order: 1,
    scopes: ["server"],
    configurableScopes: ["server"],
  },
  {
    key: "ASSIGN_AGENTS",
    label: "Assign Agents",
    description: "Allows members to manage agent-to-channel bindings",
    group: "Agents",
    groupOrder: 7,
    order: 2,
    scopes: ["server"],
    configurableScopes: ["server"],
  },
  {
    key: "TRANSFER_AGENT_OWNERSHIP",
    label: "Transfer Agent Ownership",
    description: "Allows members to transfer agent ownership to another member",
    group: "Agents",
    groupOrder: 7,
    order: 3,
    scopes: ["server"],
    configurableScopes: ["server"],
  },
];

function getBitIndex(bit: bigint): number {
  if (bit <= 0n || (bit & (bit - 1n)) !== 0n) {
    throw new Error(
      `Permission bit must be a single power-of-two value, received ${bit.toString()}`,
    );
  }

  let index = 0;
  let value = bit;
  while (value > 1n) {
    value >>= 1n;
    index += 1;
  }

  return index;
}

function assertCatalogIntegrity(
  definitions: PermissionCatalogDefinition[],
): void {
  const expectedKeys = new Set(Object.keys(Permissions) as Permission[]);
  const seenKeys = new Set<Permission>();

  for (const definition of definitions) {
    if (seenKeys.has(definition.key)) {
      throw new Error(
        `Duplicate permission catalog entry for ${definition.key}`,
      );
    }
    seenKeys.add(definition.key);
  }

  if (seenKeys.size !== expectedKeys.size) {
    const missing = [...expectedKeys].filter((key) => !seenKeys.has(key));
    const extra = [...seenKeys].filter((key) => !expectedKeys.has(key));
    throw new Error(
      `Permission catalog mismatch. Missing: ${missing.join(", ") || "none"}, extra: ${extra.join(", ") || "none"}`,
    );
  }
}

function toCatalogEntry(
  definition: PermissionCatalogDefinition,
): PermissionCatalogEntry {
  const bit = Permissions[definition.key];

  return Object.freeze({
    ...definition,
    bit,
    bitIndex: getBitIndex(bit),
    configurable: definition.configurableScopes.length > 0,
    defaultEnabled: (DEFAULT_PERMISSIONS & bit) !== 0n,
  });
}

assertCatalogIntegrity(PERMISSION_CATALOG_DEFINITIONS);

export const PERMISSION_CATALOG: readonly PermissionCatalogEntry[] =
  Object.freeze(
    [...PERMISSION_CATALOG_DEFINITIONS]
      .map(toCatalogEntry)
      .sort(
        (a, b) =>
          a.groupOrder - b.groupOrder ||
          a.order - b.order ||
          a.bitIndex - b.bitIndex,
      ),
  );

export const PERMISSION_CATALOG_BY_KEY: Readonly<
  Record<Permission, PermissionCatalogEntry>
> = Object.freeze(
  Object.fromEntries(
    PERMISSION_CATALOG.map((entry) => [entry.key, entry]),
  ) as Record<Permission, PermissionCatalogEntry>,
);

export function getConfigurablePermissionsForScope(
  scope: PermissionScope,
): PermissionCatalogEntry[] {
  return PERMISSION_CATALOG.filter((entry) =>
    entry.configurableScopes.includes(scope),
  );
}

export function serializePermissionCatalogEntry(
  entry: PermissionCatalogEntry,
): SerializedPermissionCatalogEntry {
  return {
    ...entry,
    bit: entry.bit.toString(),
    scopes: [...entry.scopes],
    configurableScopes: [...entry.configurableScopes],
  };
}

export function serializePermissionCatalog(
  catalog: readonly PermissionCatalogEntry[] = PERMISSION_CATALOG,
): SerializedPermissionCatalogEntry[] {
  return catalog.map(serializePermissionCatalogEntry);
}
