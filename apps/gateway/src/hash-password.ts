/**
 * Standalone password hashing utility for infrastructure scripts.
 *
 * Reads ADMIN_PASSWORD from env, applies the double-hash flow
 * (SHA-256 + Argon2id) using canonical parameters from @commune/gateway-shared,
 * and writes the resulting hash to stdout.
 *
 * Bundled into the gateway Docker image so create-admin.sh can hash passwords
 * without hardcoding Argon2 parameters.
 */
import { hashPassword, sha256Hex } from "@commune/gateway-shared";

const password = process.env.ADMIN_PASSWORD;
if (!password) {
  process.stderr.write(
    "Error: ADMIN_PASSWORD environment variable is required\n",
  );
  process.exit(1);
}

const sha256 = sha256Hex(password);
const hash = await hashPassword(sha256);
process.stdout.write(hash);
