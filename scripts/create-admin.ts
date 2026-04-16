#!/usr/bin/env tsx

/**
 * Create Global Admin User Script
 *
 * Creates an initial global admin user for local development.
 * Useful when wiping the database and needing to bootstrap admin access.
 *
 * Usage:
 *   pnpm db:admin
 *
 * Default credentials (can be customized via environment variables):
 *   Username: admin
 *   Email:    admin@localhost.de
 *   Password: admin
 *
 * Environment variables:
 *   ADMIN_USERNAME - Custom username (default: admin)
 *   ADMIN_EMAIL    - Custom email (default: admin@localhost.de)
 *   ADMIN_PASSWORD - Custom password (default: admin)
 *
 * Security note:
 *   Uses the double-hash password architecture (SHA-256 client-side, then
 *   Argon2id server-side) so the hash stored here matches what the gateway
 *   would have produced from a live signup.
 *
 * Related:
 *   - F020: Global Admin System (docs/features/f020-global-admin.md)
 *   - Reference: apps/admin-gateway/src/platform/bootstrap.ts (prod equivalent)
 */

import { db } from "../packages/db";
import {
  users,
  userCredentials,
  globalAdmins,
} from "../packages/db/src/schema";
import { hashPassword } from "../packages/gateway-shared/src/password";
import { eq } from "drizzle-orm";
import crypto from "crypto";

const DEFAULT_USERNAME = process.env.ADMIN_USERNAME || "admin";
const DEFAULT_EMAIL = process.env.ADMIN_EMAIL || "admin@localhost.de";
const DEFAULT_PASSWORD = process.env.ADMIN_PASSWORD || "admin";

export async function createAdminUser(
  username: string = DEFAULT_USERNAME,
  email: string = DEFAULT_EMAIL,
  plaintextPassword: string = DEFAULT_PASSWORD,
): Promise<{ userId: string; created: boolean }> {
  const existing = await db.query.users.findFirst({
    where: eq(users.username, username),
  });

  let userId: string;
  let created = false;

  if (existing) {
    userId = existing.id;
  } else {
    // SHA-256 first (emulates client-side pre-hash), then Argon2id server-side.
    const clientHash = crypto
      .createHash("sha256")
      .update(plaintextPassword)
      .digest("hex");
    const passwordHash = await hashPassword(clientHash);
    const now = new Date();

    // actors + user_credentials must be inserted atomically; the FK on
    // user_credentials.actor_id would fail if a crash stranded a half-row.
    const newUser = await db.transaction(async (tx) => {
      const [actor] = await tx
        .insert(users)
        .values({
          username,
          displayName: "Administrator",
          actorType: "human",
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: users.id });

      await tx.insert(userCredentials).values({
        actorId: actor!.id,
        email,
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
    created = true;
  }

  const existingAdmin = await db.query.globalAdmins.findFirst({
    where: eq(globalAdmins.userId, userId),
  });

  if (!existingAdmin || existingAdmin.revokedAt) {
    await db
      .insert(globalAdmins)
      .values({
        userId,
        grantedBy: userId,
        reason: "Initial bootstrap admin created via script",
        revokedAt: null,
      })
      .onConflictDoUpdate({
        target: globalAdmins.userId,
        set: { revokedAt: null, grantedAt: new Date() },
      });
  }

  return { userId, created };
}

// Only run when invoked directly (tsx sets argv[1] to the resolved script path).
const invokedPath = process.argv[1] ?? "";
const isMainScript =
  invokedPath.endsWith("/scripts/create-admin.ts") ||
  invokedPath.endsWith("/scripts/create-admin.js");

if (isMainScript) {
  (async () => {
    try {
      // eslint-disable-next-line no-console
      console.log("🔧 Creating global admin user...\n");
      const { userId, created } = await createAdminUser();
      // eslint-disable-next-line no-console
      console.log(
        created
          ? `✓ Created user "${DEFAULT_USERNAME}" (${userId})`
          : `✓ User "${DEFAULT_USERNAME}" already existed (${userId})`,
      );
      // eslint-disable-next-line no-console
      console.log("✓ Global admin privileges granted\n");
      // eslint-disable-next-line no-console
      console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
      // eslint-disable-next-line no-console
      console.log(
        `Credentials:\n  Username: ${DEFAULT_USERNAME}\n  Email:    ${DEFAULT_EMAIL}\n  Password: ${DEFAULT_PASSWORD}`,
      );
      // eslint-disable-next-line no-console
      console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
      process.exit(0);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error("\n❌ Error creating admin user:", err);
      process.exit(1);
    }
  })();
}
