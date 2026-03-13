/**
 * F048 Phase 2: Validate consistency between old users columns and new tables.
 * Run: pnpm --filter @commune/db run validate-actors
 *
 * Returns exit code 0 if consistent, 1 if mismatches found.
 */

import postgres from "postgres";

const connectionString =
  process.env.DATABASE_URL ||
  "postgresql://commune:commune@127.0.0.1:5433/commune";

const sql = postgres(connectionString);

interface Issue {
  id?: string;
  actor_id?: string;
  username?: string;
  issue: string;
}

async function validate(): Promise<boolean> {
  let hasIssues = false;

  // 1. Human users missing credentials
  const missingCreds = await sql<Issue[]>`
    SELECT u.id, u.username, 'MISSING_CREDENTIALS' AS issue
    FROM users u
    LEFT JOIN user_credentials uc ON uc.actor_id = u.id
    WHERE u.user_type = 'human' AND uc.actor_id IS NULL
  `;
  if (missingCreds.length > 0) {
    console.error(
      `❌ ${missingCreds.length} human users missing user_credentials row`,
    );
    hasIssues = true;
  }

  // 2. Agent users missing agents row
  const missingAgents = await sql<Issue[]>`
    SELECT u.id, u.username, 'MISSING_AGENT_ROW' AS issue
    FROM users u
    LEFT JOIN agents a ON a.actor_id = u.id
    WHERE u.user_type = 'agent' AND a.actor_id IS NULL
  `;
  if (missingAgents.length > 0) {
    console.error(`❌ ${missingAgents.length} agent users missing agents row`);
    hasIssues = true;
  }

  // 3. Email mismatches
  const emailMismatch = await sql<Issue[]>`
    SELECT u.id, u.username, 'EMAIL_MISMATCH' AS issue
    FROM users u JOIN user_credentials uc ON uc.actor_id = u.id
    WHERE u.email != uc.email
  `;
  if (emailMismatch.length > 0) {
    console.error(`❌ ${emailMismatch.length} email mismatches`);
    hasIssues = true;
  }

  // 4. Password hash mismatches
  const passMismatch = await sql<Issue[]>`
    SELECT u.id, u.username, 'PASSWORD_HASH_MISMATCH' AS issue
    FROM users u JOIN user_credentials uc ON uc.actor_id = u.id
    WHERE u.password_hash != uc.password_hash
  `;
  if (passMismatch.length > 0) {
    console.error(`❌ ${passMismatch.length} password hash mismatches`);
    hasIssues = true;
  }

  // 5. Suspended_at mismatches
  const suspendMismatch = await sql<Issue[]>`
    SELECT u.id, u.username, 'SUSPENDED_AT_MISMATCH' AS issue
    FROM users u JOIN user_credentials uc ON uc.actor_id = u.id
    WHERE u.suspended_at IS DISTINCT FROM uc.suspended_at
  `;
  if (suspendMismatch.length > 0) {
    console.error(`❌ ${suspendMismatch.length} suspended_at mismatches`);
    hasIssues = true;
  }

  // 6. Owner ID mismatches
  const ownerMismatch = await sql<Issue[]>`
    SELECT u.id, u.username, 'OWNER_ID_MISMATCH' AS issue
    FROM users u JOIN agents a ON a.actor_id = u.id
    WHERE u.owner_id IS DISTINCT FROM a.owner_id
  `;
  if (ownerMismatch.length > 0) {
    console.error(`❌ ${ownerMismatch.length} owner_id mismatches`);
    hasIssues = true;
  }

  // Summary
  const [counts] = await sql`
    SELECT
      (SELECT COUNT(*) FROM users WHERE user_type = 'human') AS humans,
      (SELECT COUNT(*) FROM users WHERE user_type = 'agent') AS agents_count,
      (SELECT COUNT(*) FROM user_credentials) AS credentials,
      (SELECT COUNT(*) FROM agents) AS agents_table
  `;

  console.log(`\nSummary:`);
  console.log(`  Human users:          ${counts.humans}`);
  console.log(`  Agent users:          ${counts.agents_count}`);
  console.log(`  user_credentials rows: ${counts.credentials}`);
  console.log(`  agents table rows:     ${counts.agents_table}`);

  if (!hasIssues) {
    console.log(`\n✅ All data consistent — safe to proceed with Phase 3`);
  } else {
    console.error(`\n❌ Issues found — fix before proceeding with Phase 3`);
  }

  await sql.end();
  return !hasIssues;
}

validate().then((ok) => {
  process.exit(ok ? 0 : 1);
});
