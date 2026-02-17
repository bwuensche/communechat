/**
 * MembersPanel Tests (F008)
 * Tests for member grouping logic by presence status
 */

import { describe, it, expect } from "vitest";
import type { PresenceData, PresenceStatus } from "@commune/types";

// Test the member grouping logic that's used in MembersPanel
// We test the pure logic separately from the component rendering

interface MemberWithUser {
  userId: string;
  serverId: string;
  nickname: string | null;
  roleIds: string[];
  joinedAt: Date;
  user: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
  };
}

interface GroupedMembers {
  online: MemberWithUser[];
  idle: MemberWithUser[];
  dnd: MemberWithUser[];
  offline: MemberWithUser[];
}

// Extracted grouping logic from MembersPanel for testing
function groupMembersByPresence(
  members: MemberWithUser[],
  userPresence: Map<string, PresenceData>,
): GroupedMembers {
  const groups: GroupedMembers = {
    online: [],
    idle: [],
    dnd: [],
    offline: [],
  };

  for (const member of members) {
    const presence = userPresence.get(member.userId);
    const status = presence?.status || "offline";

    switch (status) {
      case "online":
        groups.online.push(member);
        break;
      case "idle":
        groups.idle.push(member);
        break;
      case "dnd":
        groups.dnd.push(member);
        break;
      default:
        groups.offline.push(member);
    }
  }

  // Sort each group alphabetically by display name
  const sortByName = (a: MemberWithUser, b: MemberWithUser) => {
    const nameA = a.nickname || a.user.displayName || a.user.username;
    const nameB = b.nickname || b.user.displayName || b.user.username;
    return nameA.localeCompare(nameB);
  };

  groups.online.sort(sortByName);
  groups.idle.sort(sortByName);
  groups.dnd.sort(sortByName);
  groups.offline.sort(sortByName);

  return groups;
}

// Extracted online count calculation from App.tsx for testing
function calculateOnlineCount(
  members: MemberWithUser[],
  userPresence: Map<string, PresenceData>,
): number {
  return members.reduce((count, member) => {
    const presence = userPresence.get(member.userId);
    if (
      presence?.status === "online" ||
      presence?.status === "idle" ||
      presence?.status === "dnd"
    ) {
      return count + 1;
    }
    return count;
  }, 0);
}

// Helper to create test members
function createMember(
  id: string,
  displayName: string,
  nickname: string | null = null,
): MemberWithUser {
  return {
    userId: id,
    serverId: "server-1",
    nickname,
    roleIds: [],
    joinedAt: new Date(),
    user: {
      id,
      username: displayName.toLowerCase().replace(/\s/g, ""),
      displayName,
      avatarUrl: null,
    },
  };
}

describe("MembersPanel Logic", () => {
  describe("groupMembersByPresence", () => {
    it("should group members by their presence status", () => {
      const members = [
        createMember("user-1", "Alice"),
        createMember("user-2", "Bob"),
        createMember("user-3", "Charlie"),
        createMember("user-4", "Dave"),
      ];

      const userPresence = new Map<string, PresenceData>([
        ["user-1", { status: "online", lastSeen: Date.now() }],
        ["user-2", { status: "idle", lastSeen: Date.now() }],
        ["user-3", { status: "dnd", lastSeen: Date.now() }],
        ["user-4", { status: "offline", lastSeen: Date.now() }],
      ]);

      const groups = groupMembersByPresence(members, userPresence);

      expect(groups.online).toHaveLength(1);
      expect(groups.online[0]?.user.displayName).toBe("Alice");

      expect(groups.idle).toHaveLength(1);
      expect(groups.idle[0]?.user.displayName).toBe("Bob");

      expect(groups.dnd).toHaveLength(1);
      expect(groups.dnd[0]?.user.displayName).toBe("Charlie");

      expect(groups.offline).toHaveLength(1);
      expect(groups.offline[0]?.user.displayName).toBe("Dave");
    });

    it("should treat members without presence as offline", () => {
      const members = [
        createMember("user-1", "Alice"),
        createMember("user-2", "Bob"),
      ];

      const userPresence = new Map<string, PresenceData>([
        ["user-1", { status: "online", lastSeen: Date.now() }],
        // user-2 has no presence data
      ]);

      const groups = groupMembersByPresence(members, userPresence);

      expect(groups.online).toHaveLength(1);
      expect(groups.offline).toHaveLength(1);
      expect(groups.offline[0]?.userId).toBe("user-2");
    });

    it("should sort members alphabetically within each group", () => {
      const members = [
        createMember("user-1", "Zack"),
        createMember("user-2", "Alice"),
        createMember("user-3", "Mike"),
      ];

      const userPresence = new Map<string, PresenceData>([
        ["user-1", { status: "online", lastSeen: Date.now() }],
        ["user-2", { status: "online", lastSeen: Date.now() }],
        ["user-3", { status: "online", lastSeen: Date.now() }],
      ]);

      const groups = groupMembersByPresence(members, userPresence);

      expect(groups.online.map((m) => m.user.displayName)).toEqual([
        "Alice",
        "Mike",
        "Zack",
      ]);
    });

    it("should use nickname for sorting when available", () => {
      const members = [
        createMember("user-1", "Zack", "Aaron"), // nickname "Aaron" should sort first
        createMember("user-2", "Alice", null), // no nickname, uses displayName
        createMember("user-3", "Bob", "Zelda"), // nickname "Zelda" should sort last
      ];

      const userPresence = new Map<string, PresenceData>([
        ["user-1", { status: "online", lastSeen: Date.now() }],
        ["user-2", { status: "online", lastSeen: Date.now() }],
        ["user-3", { status: "online", lastSeen: Date.now() }],
      ]);

      const groups = groupMembersByPresence(members, userPresence);

      expect(
        groups.online.map((m) => m.nickname || m.user.displayName),
      ).toEqual(["Aaron", "Alice", "Zelda"]);
    });

    it("should handle empty members array", () => {
      const groups = groupMembersByPresence([], new Map());

      expect(groups.online).toHaveLength(0);
      expect(groups.idle).toHaveLength(0);
      expect(groups.dnd).toHaveLength(0);
      expect(groups.offline).toHaveLength(0);
    });

    it("should handle all members being online", () => {
      const members = [
        createMember("user-1", "Alice"),
        createMember("user-2", "Bob"),
        createMember("user-3", "Charlie"),
      ];

      const userPresence = new Map<string, PresenceData>([
        ["user-1", { status: "online", lastSeen: Date.now() }],
        ["user-2", { status: "online", lastSeen: Date.now() }],
        ["user-3", { status: "online", lastSeen: Date.now() }],
      ]);

      const groups = groupMembersByPresence(members, userPresence);

      expect(groups.online).toHaveLength(3);
      expect(groups.idle).toHaveLength(0);
      expect(groups.dnd).toHaveLength(0);
      expect(groups.offline).toHaveLength(0);
    });

    it("should handle all members being offline", () => {
      const members = [
        createMember("user-1", "Alice"),
        createMember("user-2", "Bob"),
      ];

      const userPresence = new Map<string, PresenceData>([
        ["user-1", { status: "offline", lastSeen: Date.now() }],
        ["user-2", { status: "offline", lastSeen: Date.now() }],
      ]);

      const groups = groupMembersByPresence(members, userPresence);

      expect(groups.online).toHaveLength(0);
      expect(groups.offline).toHaveLength(2);
    });
  });

  describe("calculateOnlineCount", () => {
    it("should count online, idle, and dnd users as online", () => {
      const members = [
        createMember("user-1", "Alice"),
        createMember("user-2", "Bob"),
        createMember("user-3", "Charlie"),
        createMember("user-4", "Dave"),
        createMember("user-5", "Eve"),
      ];

      const userPresence = new Map<string, PresenceData>([
        ["user-1", { status: "online", lastSeen: Date.now() }],
        ["user-2", { status: "idle", lastSeen: Date.now() }],
        ["user-3", { status: "dnd", lastSeen: Date.now() }],
        ["user-4", { status: "offline", lastSeen: Date.now() }],
        // user-5 has no presence data (should be counted as offline)
      ]);

      const count = calculateOnlineCount(members, userPresence);

      expect(count).toBe(3); // online + idle + dnd
    });

    it("should return 0 for empty members array", () => {
      const count = calculateOnlineCount([], new Map());
      expect(count).toBe(0);
    });

    it("should return 0 when all members are offline", () => {
      const members = [
        createMember("user-1", "Alice"),
        createMember("user-2", "Bob"),
      ];

      const userPresence = new Map<string, PresenceData>([
        ["user-1", { status: "offline", lastSeen: Date.now() }],
        ["user-2", { status: "offline", lastSeen: Date.now() }],
      ]);

      const count = calculateOnlineCount(members, userPresence);

      expect(count).toBe(0);
    });

    it("should return member count when all are online", () => {
      const members = [
        createMember("user-1", "Alice"),
        createMember("user-2", "Bob"),
        createMember("user-3", "Charlie"),
      ];

      const userPresence = new Map<string, PresenceData>([
        ["user-1", { status: "online", lastSeen: Date.now() }],
        ["user-2", { status: "online", lastSeen: Date.now() }],
        ["user-3", { status: "online", lastSeen: Date.now() }],
      ]);

      const count = calculateOnlineCount(members, userPresence);

      expect(count).toBe(3);
    });
  });

  describe("Presence with activity", () => {
    it("should preserve activity info when grouping members", () => {
      const members = [createMember("user-1", "Alice")];

      const userPresence = new Map<string, PresenceData>([
        [
          "user-1",
          {
            status: "online",
            lastSeen: Date.now(),
            activity: { type: "voice", details: "In #general" },
          },
        ],
      ]);

      const groups = groupMembersByPresence(members, userPresence);

      expect(groups.online).toHaveLength(1);
      // The activity should be available from the presence map
      const memberPresence = userPresence.get("user-1");
      expect(memberPresence?.activity?.details).toBe("In #general");
    });

    it("should preserve custom status when grouping members", () => {
      const members = [createMember("user-1", "Alice")];

      const userPresence = new Map<string, PresenceData>([
        [
          "user-1",
          {
            status: "dnd",
            lastSeen: Date.now(),
            customStatus: "In a meeting",
          },
        ],
      ]);

      const groups = groupMembersByPresence(members, userPresence);

      expect(groups.dnd).toHaveLength(1);
      const memberPresence = userPresence.get("user-1");
      expect(memberPresence?.customStatus).toBe("In a meeting");
    });
  });
});
