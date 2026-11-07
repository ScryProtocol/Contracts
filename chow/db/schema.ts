// Intentionally empty by default.
// Add Drizzle tables here when the site actually needs a database.
// See examples/d1/db/schema.ts for an opt-in example.
export {};
import { sqliteTable, text, integer, index, uniqueIndex } from "drizzle-orm/sqlite-core";

export const profiles = sqliteTable("profiles", {
  id: text("id").primaryKey(),
  data: text("data").notNull(),
  version: integer("version").notNull().default(1),
});
export const groups = sqliteTable("groups", {
  id: text("id").primaryKey(),
  data: text("data").notNull(),
  version: integer("version").notNull().default(1),
});
export const areaCache = sqliteTable("area_cache", {
  query: text("query").primaryKey(),
  data: text("data").notNull(),
  expires: integer("expires").notNull(),
});
export const rateLimits = sqliteTable("rate_limits", {
  key: text("key").primaryKey(),
  until: integer("until").notNull(),
});

export const chowAccounts = sqliteTable("chow_accounts", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  recoveryHash: text("recovery_hash").notNull(),
  version: integer("version").notNull().default(1),
});
export const chowSessions = sqliteTable("chow_sessions", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull().references(() => chowAccounts.id),
  version: integer("version").notNull(),
  expires: integer("expires").notNull(),
}, table => [index("chow_session_expiry").on(table.expires)]);
export const chowAuthLimits = sqliteTable("chow_auth_limits", {
  id: text("id").primaryKey(),
  attempts: integer("attempts").notNull(),
  until: integer("until").notNull(),
}, table => [index("chow_auth_limit_expiry").on(table.until)]);

/**
 * A signed-in account's personal "My recipes" collection. `owner_id` is always the account from the session, never a
 * client's word. `data` is the validated recipe as canonical JSON; `fingerprint` is its SHA-256, so one account saves
 * the same recipe once. At most 100 rows per owner (see app/lib/saved-recipes.ts).
 */
export const savedRecipes = sqliteTable("saved_recipes", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull().references(() => chowAccounts.id),
  fingerprint: text("fingerprint").notNull(),
  data: text("data").notNull(),
  savedAt: integer("saved_at").notNull(),
}, table => [
  index("saved_recipe_owner_time").on(table.ownerId, table.savedAt),
  uniqueIndex("saved_recipe_owner_fingerprint").on(table.ownerId, table.fingerprint),
]);
