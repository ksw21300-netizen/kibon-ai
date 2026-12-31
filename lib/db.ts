import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { mkdirSync } from "node:fs";
import path from "node:path";
import * as schema from "./schema";

const DB_PATH = process.env.CHAT_DB_PATH ?? path.join(process.cwd(), "data", "chat.db");

function createDb() {
  mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const sqlite = new Database(DB_PATH);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  const database = drizzle(sqlite, { schema });
  migrate(database, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  return database;
}

const globalForDb = globalThis as unknown as { __kibonDb?: ReturnType<typeof createDb> };

export const db = (globalForDb.__kibonDb ??= createDb());
export { schema };
