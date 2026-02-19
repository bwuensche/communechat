// Invite code generation utilities

import { nanoid } from "nanoid";
import { db } from "@commune/db";
import { invites } from "@commune/db";
import { eq } from "drizzle-orm";

const INVITE_CODE_LENGTH = 8;
const MAX_RETRIES = 5;

/**
 * Generate a unique invite code
 * Retries if collision detected (unlikely with 8-char nanoid)
 */
export async function generateUniqueInviteCode(): Promise<string> {
  for (let i = 0; i < MAX_RETRIES; i++) {
    const code = nanoid(INVITE_CODE_LENGTH);

    // Check uniqueness
    const existing = await db.query.invites.findFirst({
      where: eq(invites.code, code),
    });

    if (!existing) {
      return code;
    }
  }

  throw new Error("Failed to generate unique invite code after retries");
}
