// Auto-bootstrap first admin user from environment variables
// Runs once at startup — idempotent, never crashes the server

import { db, users, userCredentials, globalAdmins } from "@commune/db";
import { eq, and, isNull, count, sql } from "drizzle-orm";
import { getLogger } from "@commune/utils/logger";
import { hashPlaintextPassword } from "../modules/admin/service";

const log = getLogger(["commune", "admin-gateway", "bootstrap"]);

/**
 * Ensure a bootstrap admin user exists.
 *
 * Reads ADMIN_BOOTSTRAP_EMAIL, ADMIN_BOOTSTRAP_USERNAME, ADMIN_BOOTSTRAP_PASSWORD
 * from environment. If all three are set and no admins exist in the database,
 * creates the user and grants global admin.
 *
 * Idempotency:
 * - If admins already exist: skips entirely
 * - If the user already exists but isn't admin: grants admin
 * - If the user already exists and is admin: no-op
 * - Errors are logged but do not crash the server
 */
export async function ensureBootstrapAdmin(): Promise<void> {
  const email = process.env.ADMIN_BOOTSTRAP_EMAIL;
  const username = process.env.ADMIN_BOOTSTRAP_USERNAME;
  const password = process.env.ADMIN_BOOTSTRAP_PASSWORD;

  // All three missing — bootstrap not configured
  if (!email && !username && !password) {
    return;
  }

  // Partial configuration — warn and skip
  if (!email || !username || !password) {
    log.warn(
      "Partial bootstrap config: ADMIN_BOOTSTRAP_EMAIL, ADMIN_BOOTSTRAP_USERNAME, and ADMIN_BOOTSTRAP_PASSWORD must all be set",
    );
    return;
  }

  try {
    // Use a PostgreSQL advisory lock to prevent race conditions when
    // multiple admin-gateway instances start concurrently. Lock ID is
    // a fixed hash so all instances contend on the same lock.
    // pg_advisory_lock blocks until acquired; pg_advisory_unlock releases.
    const BOOTSTRAP_LOCK_ID = 8675309; // arbitrary fixed constant

    await db.execute(sql`SELECT pg_advisory_lock(${BOOTSTRAP_LOCK_ID})`);

    try {
      // Check if any admins already exist
      const [adminCountResult] = await db
        .select({ count: count() })
        .from(globalAdmins)
        .where(isNull(globalAdmins.revokedAt));

      const adminCount = adminCountResult?.count ?? 0;
      if (adminCount > 0) {
        log.info("Bootstrap skipped: admins already exist", {
          adminCount,
        });
        return;
      }

      const normalizedEmail = email.toLowerCase();
      const normalizedUsername = username.toLowerCase();

      // Check if user already exists by email or username
      const existingByEmail = await db.query.userCredentials.findFirst({
        where: eq(userCredentials.email, normalizedEmail),
      });

      const existingByUsername = await db.query.users.findFirst({
        where: eq(users.username, normalizedUsername),
      });

      // Collision: email and username belong to two different accounts — ambiguous, abort
      if (
        existingByEmail &&
        existingByUsername &&
        existingByEmail.actorId !== existingByUsername.id
      ) {
        log.warn(
          "Bootstrap: email and username belong to different users — cannot proceed safely",
          {
            email: normalizedEmail,
            username: normalizedUsername,
            emailUserId: existingByEmail.actorId,
            usernameUserId: existingByUsername.id,
          },
        );
        return;
      }

      let userId: string;

      if (existingByEmail) {
        // User exists by email — verify account is safe before granting admin
        userId = existingByEmail.actorId;

        const existingActor = await db.query.users.findFirst({
          where: eq(users.id, userId),
        });

        if (existingActor && existingActor.actorType !== "human") {
          log.warn("Bootstrap: refusing to grant admin to non-human account", {
            email: normalizedEmail,
            userId,
            actorType: existingActor.actorType,
          });
          return;
        }

        if (existingByEmail.suspendedAt) {
          log.warn("Bootstrap: refusing to grant admin to suspended account", {
            email: normalizedEmail,
            userId,
          });
          return;
        }

        log.info("Bootstrap: existing user found by email, granting admin", {
          email: normalizedEmail,
          userId,
        });
      } else if (existingByUsername) {
        // User exists by username — verify account is safe before granting admin
        userId = existingByUsername.id;

        if (existingByUsername.actorType !== "human") {
          log.warn("Bootstrap: refusing to grant admin to non-human account", {
            username: normalizedUsername,
            userId,
            actorType: existingByUsername.actorType,
          });
          return;
        }

        const existingCreds = await db.query.userCredentials.findFirst({
          where: eq(userCredentials.actorId, userId),
        });

        if (existingCreds?.suspendedAt) {
          log.warn("Bootstrap: refusing to grant admin to suspended account", {
            username: normalizedUsername,
            userId,
          });
          return;
        }

        log.info("Bootstrap: existing user found by username, granting admin", {
          username: normalizedUsername,
          userId,
        });
      } else {
        // Create new user
        const passwordHash = await hashPlaintextPassword(password);
        const now = new Date();

        const newUser = await db.transaction(async (tx) => {
          const [actor] = await tx
            .insert(users)
            .values({
              username: normalizedUsername,
              displayName: username,
              actorType: "human",
              createdAt: now,
              updatedAt: now,
            })
            .returning({ id: users.id });

          await tx.insert(userCredentials).values({
            actorId: actor!.id,
            email: normalizedEmail,
            passwordHash,
            emailVerified: true,
            emailVerifiedManually: true,
            verificationToken: null,
            createdAt: now,
            updatedAt: now,
          });

          return actor!;
        });

        userId = newUser.id;
        log.info("Bootstrap: created admin user", {
          username: normalizedUsername,
          email: normalizedEmail,
          userId,
        });
      }

      // Check if already admin (defensive — shouldn't happen given the count check above)
      const existingAdmin = await db.query.globalAdmins.findFirst({
        where: and(
          eq(globalAdmins.userId, userId),
          isNull(globalAdmins.revokedAt),
        ),
      });

      if (existingAdmin) {
        log.info("Bootstrap: user is already a global admin", { userId });
        return;
      }

      // Grant global admin (self-granted for bootstrap)
      const grantedAt = new Date();
      await db
        .insert(globalAdmins)
        .values({
          userId,
          grantedBy: userId,
          grantedAt,
          reason: "Auto-bootstrapped from environment variables",
          createdAt: grantedAt,
        })
        .onConflictDoUpdate({
          target: globalAdmins.userId,
          set: {
            revokedAt: null,
            grantedAt,
          },
        });

      log.info("Bootstrap: admin privileges granted", {
        username: normalizedUsername,
        email: normalizedEmail,
        userId,
      });
    } finally {
      await db.execute(sql`SELECT pg_advisory_unlock(${BOOTSTRAP_LOCK_ID})`);
    }
  } catch (error) {
    log.error(
      "Bootstrap failed — server will continue without bootstrap admin",
      { error },
    );
  }
}
