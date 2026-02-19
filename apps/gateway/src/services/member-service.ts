// Member business logic (F005)

import { db, members, memberRoles, roles, users } from "@commune/db";
import { eq, and, desc, gt, sql, ilike, or } from "drizzle-orm";
import type { Member } from "@commune/types";
import {
  checkManageRolesPermission,
  checkMembership,
  canManageRole,
  getHighestRolePosition,
} from "../lib/permissions";
import { recomputePermissionProjectionsForMember } from "../lib/permissions-projection";
import { publishRoleEvent } from "../lib/pubsub";
import { createAuditLog, captureMemberChanges } from "./audit-service";

// Error types
export type MemberErrorCode =
  | "NOT_MEMBER"
  | "PERMISSION_DENIED"
  | "MEMBER_NOT_FOUND"
  | "ROLE_NOT_FOUND"
  | "CANNOT_MODIFY_HIGHER_MEMBER"
  | "CANNOT_ASSIGN_HIGHER_ROLE"
  | "INVALID_INPUT";

export interface MemberError {
  code: MemberErrorCode;
  message: string;
}

export type MemberResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: MemberError };

// Public member type with user info
export interface MemberWithUser {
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

async function refreshMemberPermissionProjections(
  serverId: string,
  userId: string,
): Promise<void> {
  try {
    await recomputePermissionProjectionsForMember(serverId, userId);
  } catch (error) {
    console.error(
      "Failed to refresh permission projections for member:",
      { serverId, userId },
      error,
    );
  }
}

/**
 * Get all members of a server with their roles (paginated)
 */
export async function getServerMembers(
  serverId: string,
  userId: string,
  options: { limit?: number; after?: string } = {},
): Promise<MemberResult<{ members: MemberWithUser[]; hasMore: boolean }>> {
  const { limit = 50, after } = options;

  // Check membership
  const memberCheck = await checkMembership(userId, serverId);
  if (!memberCheck.ok) {
    return {
      ok: false,
      error: {
        code: memberCheck.error.code,
        message: memberCheck.error.message,
      },
    };
  }

  try {
    // Build query conditions
    const conditions = [eq(members.serverId, serverId)];

    // Cursor-based pagination
    if (after) {
      const afterMember = await db.query.members.findFirst({
        where: and(eq(members.serverId, serverId), eq(members.userId, after)),
      });
      if (afterMember) {
        conditions.push(gt(members.joinedAt, afterMember.joinedAt));
      }
    }

    // Fetch members with user info
    const fetchLimit = limit + 1;
    const memberRecords = await db
      .select({
        member: members,
        user: {
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
        },
      })
      .from(members)
      .innerJoin(users, eq(members.userId, users.id))
      .where(and(...conditions))
      .orderBy(desc(members.joinedAt))
      .limit(fetchLimit);

    // Check if there are more members
    const hasMore = memberRecords.length > limit;
    const resultMembers = hasMore
      ? memberRecords.slice(0, limit)
      : memberRecords;

    // Get role IDs for each member
    const memberUserIds = resultMembers.map((r) => r.member.userId);

    // Skip role query if there are no members
    let allMemberRoles: { userId: string; roleId: string }[] = [];
    if (memberUserIds.length > 0) {
      allMemberRoles = await db
        .select({
          userId: memberRoles.userId,
          roleId: memberRoles.roleId,
        })
        .from(memberRoles)
        .where(
          and(
            eq(memberRoles.serverId, serverId),

            sql`${memberRoles.userId} IN (${sql.join(
              memberUserIds.map((id) => sql`${id}`),
              sql`, `,
            )})`,
          ),
        );
    }

    // Group role IDs by user
    const rolesByUser = new Map<string, string[]>();
    for (const mr of allMemberRoles) {
      const existing = rolesByUser.get(mr.userId) || [];
      existing.push(mr.roleId);
      rolesByUser.set(mr.userId, existing);
    }

    // Transform to public type
    const membersWithRoles: MemberWithUser[] = resultMembers.map((record) => ({
      userId: record.member.userId,
      serverId: record.member.serverId,
      nickname: record.member.nickname,
      roleIds: rolesByUser.get(record.member.userId) || [],
      joinedAt: record.member.joinedAt,
      user: {
        id: record.user.id,
        username: record.user.username,
        displayName: record.user.displayName || record.user.username,
        avatarUrl: record.user.avatarUrl,
      },
    }));

    return {
      ok: true,
      value: { members: membersWithRoles, hasMore },
    };
  } catch (error) {
    console.error("Failed to get server members:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to fetch members" },
    };
  }
}

/**
 * Get a single member with their roles
 */
export async function getMember(
  serverId: string,
  targetUserId: string,
  actorUserId: string,
): Promise<MemberResult<MemberWithUser>> {
  // Check actor membership
  const memberCheck = await checkMembership(actorUserId, serverId);
  if (!memberCheck.ok) {
    return {
      ok: false,
      error: {
        code: memberCheck.error.code,
        message: memberCheck.error.message,
      },
    };
  }

  try {
    // Get target member with user info
    const memberRecord = await db
      .select({
        member: members,
        user: {
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
        },
      })
      .from(members)
      .innerJoin(users, eq(members.userId, users.id))
      .where(
        and(eq(members.serverId, serverId), eq(members.userId, targetUserId)),
      )
      .limit(1);

    const record = memberRecord[0];
    if (!record) {
      return {
        ok: false,
        error: { code: "MEMBER_NOT_FOUND", message: "Member not found" },
      };
    }

    // Get member's role IDs
    const memberRoleRecords = await db
      .select({ roleId: memberRoles.roleId })
      .from(memberRoles)
      .where(
        and(
          eq(memberRoles.serverId, serverId),
          eq(memberRoles.userId, targetUserId),
        ),
      );

    return {
      ok: true,
      value: {
        userId: record.member.userId,
        serverId: record.member.serverId,
        nickname: record.member.nickname,
        roleIds: memberRoleRecords.map((r) => r.roleId),
        joinedAt: record.member.joinedAt,
        user: {
          id: record.user.id,
          username: record.user.username,
          displayName: record.user.displayName || record.user.username,
          avatarUrl: record.user.avatarUrl,
        },
      },
    };
  } catch (error) {
    console.error("Failed to get member:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to fetch member" },
    };
  }
}

/**
 * Update a member's roles (requires MANAGE_ROLES)
 */
export async function updateMemberRoles(
  serverId: string,
  targetUserId: string,
  actorUserId: string,
  roleIds: string[],
): Promise<MemberResult<MemberWithUser>> {
  // Check MANAGE_ROLES permission
  const permCheck = await checkManageRolesPermission(actorUserId, serverId);
  if (!permCheck.ok) {
    return {
      ok: false,
      error: { code: permCheck.error.code, message: permCheck.error.message },
    };
  }

  const actorHighestPosition = permCheck.value.highestPosition;

  try {
    // Check target member exists
    const targetMember = await db.query.members.findFirst({
      where: and(
        eq(members.serverId, serverId),
        eq(members.userId, targetUserId),
      ),
    });

    if (!targetMember) {
      return {
        ok: false,
        error: { code: "MEMBER_NOT_FOUND", message: "Member not found" },
      };
    }

    // Get target's current roles to check hierarchy
    const targetCurrentRoles = await db
      .select({ position: roles.position })
      .from(memberRoles)
      .innerJoin(roles, eq(memberRoles.roleId, roles.id))
      .where(
        and(
          eq(memberRoles.serverId, serverId),
          eq(memberRoles.userId, targetUserId),
        ),
      );

    // Get target's highest position
    const targetHighestPosition = getHighestRolePosition(targetCurrentRoles);

    // Cannot modify roles of members with higher/equal position (unless self)
    if (
      targetUserId !== actorUserId &&
      !canManageRole(actorHighestPosition, targetHighestPosition)
    ) {
      return {
        ok: false,
        error: {
          code: "CANNOT_MODIFY_HIGHER_MEMBER",
          message:
            "You cannot modify roles of members with equal or higher position",
        },
      };
    }

    // Validate all requested roles exist and belong to this server
    const validRoles = await db.query.roles.findMany({
      where: eq(roles.serverId, serverId),
    });

    const roleMap = new Map(validRoles.map((r) => [r.id, r]));
    const validRoleIds: string[] = [];

    for (const roleId of roleIds) {
      const role = roleMap.get(roleId);

      if (!role) {
        return {
          ok: false,
          error: {
            code: "ROLE_NOT_FOUND",
            message: `Role ${roleId} not found`,
          },
        };
      }

      // Cannot assign @everyone role (it's implicit)
      if (role.isDefault) {
        continue;
      }

      // Cannot assign roles with position >= actor's highest position
      if (!canManageRole(actorHighestPosition, role.position)) {
        return {
          ok: false,
          error: {
            code: "CANNOT_ASSIGN_HIGHER_ROLE",
            message:
              "You cannot assign roles with equal or higher position than your highest role",
          },
        };
      }

      validRoleIds.push(roleId);
    }

    // Update member's roles in a transaction
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await db.transaction(async (tx: any) => {
      // Remove all current roles (except we don't need to remove @everyone)
      await tx
        .delete(memberRoles)
        .where(
          and(
            eq(memberRoles.serverId, serverId),
            eq(memberRoles.userId, targetUserId),
          ),
        );

      // Add new roles
      if (validRoleIds.length > 0) {
        await tx.insert(memberRoles).values(
          validRoleIds.map((roleId) => ({
            userId: targetUserId,
            serverId,
            roleId,
          })),
        );
      }
    });

    // Member role changes affect this member's server + channel projections.
    await refreshMemberPermissionProjections(serverId, targetUserId);

    // Get updated member
    const result = await getMember(serverId, targetUserId, actorUserId);

    // Publish member roles updated event
    if (result.ok) {
      await publishRoleEvent(serverId, {
        type: "member:roles_updated",
        serverId,
        member: {
          userId: result.value.userId,
          serverId: result.value.serverId,
          nickname: result.value.nickname,
          roleIds: result.value.roleIds,
          joinedAt: result.value.joinedAt,
        },
      });

      // Create audit log entry (F017)
      // Note: We use validRoleIds as the new roles since they were just assigned
      await createAuditLog(serverId, actorUserId, "MEMBER_ROLES_UPDATE", {
        targetType: "member",
        targetId: targetUserId,
        changes: captureMemberChanges(
          { roleIds: [], nickname: result.value.nickname }, // Old roles were cleared
          { roleIds: validRoleIds, nickname: result.value.nickname },
        ),
      });
    }

    return result;
  } catch (error) {
    console.error("Failed to update member roles:", error);
    return {
      ok: false,
      error: {
        code: "INVALID_INPUT",
        message: "Failed to update member roles",
      },
    };
  }
}

// Member search result (F036)
export interface MemberSearchResult {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  nickname: string | null;
}

/**
 * Search server members by username, displayName, or nickname (F036)
 * Uses prefix matching (ILIKE 'query%') for autocomplete performance
 */
export async function searchServerMembers(
  serverId: string,
  actorId: string,
  query: string,
  limit: number = 8,
  options?: { userTypeFilter?: string },
): Promise<MemberResult<MemberSearchResult[]>> {
  // Check membership
  const memberCheck = await checkMembership(actorId, serverId);
  if (!memberCheck.ok) {
    return {
      ok: false,
      error: {
        code: memberCheck.error.code,
        message: memberCheck.error.message,
      },
    };
  }

  try {
    // If no query, return first N members (recent joiners)
    // For search, use prefix matching for autocomplete-style search
    const searchPattern = query ? `${query}%` : "%";

    const conditions = [eq(members.serverId, serverId)];

    if (query) {
      conditions.push(
        or(
          ilike(users.username, searchPattern),
          ilike(users.displayName, searchPattern),
          ilike(members.nickname, searchPattern),
        )!,
      );
    }

    if (options?.userTypeFilter) {
      conditions.push(eq(users.userType, options.userTypeFilter));
    }

    const results = await db
      .select({
        userId: members.userId,
        username: users.username,
        displayName: users.displayName,
        avatarUrl: users.avatarUrl,
        nickname: members.nickname,
      })
      .from(members)
      .innerJoin(users, eq(members.userId, users.id))
      .where(and(...conditions))
      .orderBy(desc(members.joinedAt))
      .limit(limit);

    const searchResults: MemberSearchResult[] = results.map((r) => ({
      userId: r.userId,
      username: r.username,
      displayName: r.displayName || r.username,
      avatarUrl: r.avatarUrl,
      nickname: r.nickname,
    }));

    return { ok: true, value: searchResults };
  } catch (error) {
    console.error("Failed to search server members:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to search members" },
    };
  }
}

/**
 * Update a member's nickname
 */
export async function updateMemberNickname(
  serverId: string,
  targetUserId: string,
  actorUserId: string,
  nickname: string | null,
): Promise<MemberResult<MemberWithUser>> {
  // Check membership
  const memberCheck = await checkMembership(actorUserId, serverId);
  if (!memberCheck.ok) {
    return {
      ok: false,
      error: {
        code: memberCheck.error.code,
        message: memberCheck.error.message,
      },
    };
  }

  // If changing someone else's nickname, need MANAGE_ROLES permission
  if (targetUserId !== actorUserId) {
    const permCheck = await checkManageRolesPermission(actorUserId, serverId);
    if (!permCheck.ok) {
      return {
        ok: false,
        error: { code: permCheck.error.code, message: permCheck.error.message },
      };
    }
  }

  try {
    // Get old nickname before update
    const oldMember = await db.query.members.findFirst({
      where: and(
        eq(members.serverId, serverId),
        eq(members.userId, targetUserId),
      ),
    });

    const oldNickname = oldMember?.nickname ?? null;

    // Update nickname
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const [updated]: any[] = await db
      .update(members)
      .set({ nickname: nickname?.trim() || null })
      .where(
        and(eq(members.serverId, serverId), eq(members.userId, targetUserId)),
      )
      .returning();

    if (!updated) {
      return {
        ok: false,
        error: { code: "MEMBER_NOT_FOUND", message: "Member not found" },
      };
    }

    // Create audit log entry (F017) - only if nickname actually changed
    const newNickname = nickname?.trim() || null;
    if (oldNickname !== newNickname) {
      await createAuditLog(serverId, actorUserId, "MEMBER_NICKNAME_UPDATE", {
        targetType: "member",
        targetId: targetUserId,
        changes: captureMemberChanges(
          { roleIds: [], nickname: oldNickname },
          { roleIds: [], nickname: newNickname },
        ),
      });
    }

    // Return updated member
    return getMember(serverId, targetUserId, actorUserId);
  } catch (error) {
    console.error("Failed to update member nickname:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to update nickname" },
    };
  }
}
