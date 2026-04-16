// Single source of truth for the global-admin DB lookup inside the admin
// gateway. Exported so every admin module (auth/routes, feedback/service,
// etc.) can import from one place instead of reimplementing the same query
// (review CQ-003).
//
// The lookup is uncached — within a single request, callers that need to
// check admin status multiple times should cache at the call site. The
// admin gateway doesn't have the main gateway's request-scoped AsyncLocal
// cache, and the typical admin route only checks once per request anyway.

import { db, globalAdmins } from "@commune/db";
import { eq, and, isNull } from "drizzle-orm";

/**
 * Returns true when the user has an active global-admin row (not revoked).
 */
export async function isGlobalAdmin(userId: string): Promise<boolean> {
  const admin = await db.query.globalAdmins.findFirst({
    where: and(eq(globalAdmins.userId, userId), isNull(globalAdmins.revokedAt)),
  });
  return !!admin;
}
