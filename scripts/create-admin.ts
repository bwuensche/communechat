#!/usr/bin/env tsx

/**
 * Create Global Admin User Script
 *
 * Creates an initial global admin user for local development.
 * Useful when wiping the database and needing to bootstrap admin access.
 *
 * Usage:
 *   pnpm tsx scripts/create-admin.ts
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
 *   This script uses the double-hash password architecture (SHA-256 + Argon2id).
 *   The password is hashed client-side with SHA-256, then server-side with Argon2id.
 *
 * Related:
 *   - F020: Global Admin System (docs/features/f020-global-admin.md)
 *   - Database schema: packages/db/src/schema.ts (globalAdmins table)
 */

import { db } from "../packages/db";
import { users, globalAdmins } from "../packages/db/src/schema";
import { hashPassword } from "../apps/gateway/src/lib/password";
import { eq } from "drizzle-orm";
import crypto from "crypto";

// Configuration from environment or defaults
const USERNAME = process.env.ADMIN_USERNAME || "admin";
const EMAIL = process.env.ADMIN_EMAIL || "admin@localhost.de";
const PLAINTEXT_PASSWORD = process.env.ADMIN_PASSWORD || "admin";

async function createAdminUser() {
  console.log("🔧 Creating global admin user...\n");

  try {
    // Check if user already exists
    const existingUser = await db.query.users.findFirst({
      where: eq(users.username, USERNAME),
    });

    let userId: string;

    if (existingUser) {
      console.log(
        `✓ User "${USERNAME}" already exists (ID: ${existingUser.id})`,
      );
      userId = existingUser.id;
    } else {
      // Step 1: Hash password with SHA-256 (simulating client-side hash)
      const clientHash = crypto
        .createHash("sha256")
        .update(PLAINTEXT_PASSWORD)
        .digest("hex");

      // Step 2: Hash the client hash with Argon2id (server-side hash)
      console.log("🔐 Hashing password with Argon2id...");
      const passwordHash = await hashPassword(clientHash);

      // Step 3: Create user account
      console.log("👤 Creating user account...");
      const [newUser] = await db
        .insert(users)
        .values({
          email: EMAIL,
          username: USERNAME,
          displayName: "Administrator",
          passwordHash,
          emailVerified: true,
          emailVerifiedManually: true, // Skip email verification
        })
        .returning();

      userId = newUser.id;
      console.log(`✓ Created user "${USERNAME}" (ID: ${userId})`);
    }

    // Check if already a global admin
    const existingAdmin = await db.query.globalAdmins.findFirst({
      where: eq(globalAdmins.userId, userId),
    });

    if (existingAdmin && !existingAdmin.revokedAt) {
      console.log("✓ User is already a global admin");
    } else {
      // Grant global admin privileges
      console.log("⚡ Granting global admin privileges...");
      await db
        .insert(globalAdmins)
        .values({
          userId,
          grantedBy: userId, // Self-granted for bootstrap
          reason: "Initial bootstrap admin created via script",
          revokedAt: null,
        })
        .onConflictDoUpdate({
          target: globalAdmins.userId,
          set: {
            revokedAt: null, // Un-revoke if previously revoked
            grantedAt: new Date(),
          },
        });
      console.log("✓ Granted global admin privileges");
    }

    console.log("\n✅ Success! Global admin user is ready.\n");
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log("Credentials:");
    console.log(`  Username: ${USERNAME}`);
    console.log(`  Email:    ${EMAIL}`);
    console.log(`  Password: ${PLAINTEXT_PASSWORD}`);
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log("\n📌 Next steps:");
    console.log("  1. Start the gateway: pnpm dev");
    console.log("  2. Login with the credentials above");
    console.log("  3. Access the admin dashboard at: /admin");
    console.log(
      "\n💡 Tip: This user has ADMINISTRATOR permissions in all servers automatically.\n",
    );
  } catch (error) {
    console.error("\n❌ Error creating admin user:");
    console.error(error);
    process.exit(1);
  } finally {
    // Close database connection
    process.exit(0);
  }
}

// Run the script
createAdminUser();
