// Dev bootstrap service — creates pre-verified users for local development.
//
// SECURITY: This module is ONLY reachable when DEV_BOOTSTRAP_TOKEN is set at
// gateway startup. The router is conditionally mounted in apps/gateway/src/index.ts.
// Never enable DEV_BOOTSTRAP_TOKEN in staging/production environments.
//
// Mirrors the register flow in modules/auth/service.ts, but:
//   - Forces emailVerified: true
//   - Skips sending a verification email
//   - Bypasses the platform "registration disabled" gate
//   - Bypasses IP rate limiting
//
// The CLI uses this to provision deterministic e2e-agent/e2e-human users
// without touching the DB directly.

import { db, users, userCredentials } from "@commune/db";
import { eq } from "drizzle-orm";
import { getLogger } from "@commune/utils/logger";

import { type Result, ok, err } from "../../platform/result";
import { hashPassword } from "../../platform/password";

const log = getLogger(["commune", "gateway", "dev"]);

export type DevErrorCode = "EMAIL_EXISTS" | "USERNAME_EXISTS" | "INVALID_INPUT";

export interface DevUserSummary {
  id: string;
  email: string;
  username: string;
  displayName: string;
  createdAt: Date;
}

/**
 * Result of creating a dev bootstrap user.
 *
 * Extends the normal Result<T> shape with an optional `existing` field on the
 * error branch so EMAIL_EXISTS conflicts can return the existing user payload
 * without a second round trip — the CLI uses this for idempotent fetch-and-continue.
 */
export type CreateDevUserResult =
  | { ok: true; value: DevUserSummary }
  | {
      ok: false;
      error: { code: DevErrorCode; message: string };
      existing?: DevUserSummary;
    };

export async function createDevUser(input: {
  email: string;
  username: string;
  password: string; // SHA-256 hex (64 chars), same shape as /register
  displayName?: string;
}): Promise<CreateDevUserResult> {
  const normalizedEmail = input.email.toLowerCase();
  const normalizedUsername = input.username.toLowerCase();
  const displayName =
    input.displayName && input.displayName.trim().length > 0
      ? input.displayName
      : input.username; // Preserve original casing from input

  try {
    // Check email uniqueness — if taken, return the existing user so the CLI
    // can fetch-and-continue without a second round trip.
    const existingEmailRows = await db
      .select({
        actorId: userCredentials.actorId,
        email: userCredentials.email,
      })
      .from(userCredentials)
      .where(eq(userCredentials.email, normalizedEmail));
    const existingEmail = existingEmailRows[0];
    if (existingEmail) {
      const existingUser = await db.query.users.findFirst({
        where: eq(users.id, existingEmail.actorId),
      });
      if (existingUser) {
        return {
          ok: false,
          error: { code: "EMAIL_EXISTS", message: "Email already registered" },
          existing: {
            id: existingUser.id,
            email: existingEmail.email,
            username: existingUser.username,
            displayName: existingUser.displayName || existingUser.username,
            createdAt: existingUser.createdAt,
          },
        };
      }
      // Orphan credential row — report generic conflict.
      return {
        ok: false,
        error: { code: "EMAIL_EXISTS", message: "Email already registered" },
      };
    }

    // Check username uniqueness.
    const existingUsername = await db.query.users.findFirst({
      where: eq(users.username, normalizedUsername),
    });
    if (existingUsername) {
      return {
        ok: false,
        error: { code: "USERNAME_EXISTS", message: "Username already taken" },
      };
    }

    // Hash the (already client-side SHA-256'd) password with argon2id.
    const passwordHash = await hashPassword(input.password);

    // Create actor + pre-verified credentials in a single transaction.
    const created = await db.transaction(async (tx) => {
      const [newUser] = await tx
        .insert(users)
        .values({
          username: normalizedUsername,
          displayName,
        })
        .returning();

      if (!newUser) {
        throw new Error("Failed to insert user row");
      }

      await tx.insert(userCredentials).values({
        actorId: newUser.id,
        email: normalizedEmail,
        passwordHash,
        verificationToken: null,
        emailVerified: true,
      });

      return newUser;
    });

    log.info("Dev bootstrap user created", {
      userId: created.id,
      username: normalizedUsername,
    });

    return {
      ok: true,
      value: {
        id: created.id,
        email: normalizedEmail,
        username: created.username,
        displayName: created.displayName || created.username,
        createdAt: created.createdAt,
      },
    };
  } catch (error) {
    log.error("Failed to create dev bootstrap user", { error });
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to create dev user" },
    };
  }
}

// Re-export Result helpers for test convenience; not used by this module.
export type { Result };
export { ok, err };
