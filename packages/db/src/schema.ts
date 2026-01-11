// Database schema definitions using Drizzle ORM

import {
  pgTable,
  uuid,
  varchar,
  text,
  timestamp,
  boolean,
  index,
} from 'drizzle-orm/pg-core';

// Users table
export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    email: varchar('email', { length: 255 }).notNull().unique(),
    username: varchar('username', { length: 32 }).notNull().unique(),
    displayName: varchar('display_name', { length: 64 }),
    passwordHash: varchar('password_hash', { length: 255 }).notNull(),
    avatarUrl: text('avatar_url'),
    status: varchar('status', { length: 20 }).default('offline'),
    emailVerified: boolean('email_verified').default(false).notNull(),
    verificationToken: varchar('verification_token', { length: 64 }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => ({
    emailIdx: index('idx_users_email').on(table.email),
    usernameIdx: index('idx_users_username').on(table.username),
    verificationTokenIdx: index('idx_users_verification_token').on(
      table.verificationToken
    ),
  })
);

// Type exports for use in application code
export type UserRecord = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
