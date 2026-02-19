# Scripts

Utility scripts for development, testing, and maintenance.

## Available Scripts

### `create-admin.ts`

Creates an initial global admin user for local development. Useful when wiping the database and needing to bootstrap admin access.

**Usage:**

```bash
# Simple way (recommended)
pnpm db:admin

# Or direct execution
pnpm tsx scripts/create-admin.ts
```

**Default credentials:**

- Username: `admin`
- Email: `admin@localhost.de`
- Password: `admin`

**Custom credentials via environment variables:**

```bash
ADMIN_USERNAME=myuser ADMIN_EMAIL=me@example.com ADMIN_PASSWORD=secret pnpm tsx scripts/create-admin.ts
```

**What it does:**

1. Creates a user account with the specified credentials
2. Marks the email as verified (skips verification flow)
3. Grants global admin privileges
4. Uses the double-hash password architecture (SHA-256 + Argon2id)

**Related documentation:**

- [F020: Global Admin System](../docs/features/f020-global-admin.md)

---

### `generate-notification-sounds.ts`

Generates notification sound files for the application.

**Usage:**

```bash
pnpm tsx scripts/generate-notification-sounds.ts
```

---

### `generate-db-schema-report.ts`

Creates a visual HTML report of the Drizzle database schema, including:

- Parsed table + column metadata
- Foreign keys + indexes and derived relation graph
- Automated quality checks and recommendations

**Usage:**

```bash
node --import tsx scripts/generate-db-schema-report.ts --schema packages/db/src/schema.ts --output scripts/db-schema-report.html --snapshot packages/db/migrations/meta/0000_snapshot.json
```

Use a different migration snapshot:

```bash
node --import tsx scripts/generate-db-schema-report.ts --schema packages/db/src/schema.ts --output scripts/db-schema-report.html --snapshot path/to/snapshot.json
```

or use the npm script:

```bash
pnpm db:schema-report
```

## Running Scripts

All scripts in this directory should be run using `tsx` for TypeScript support:

```bash
pnpm tsx scripts/<script-name>.ts
```

## Notes

- Scripts are included in the repository for development convenience
- Scripts may directly access the database and bypass normal application logic
- Always review a script before running it, especially on production data
- Some scripts require environment variables (DATABASE_URL, etc.)
