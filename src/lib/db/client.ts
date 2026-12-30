import "server-only";
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "./schema";

/** Opens the database, creating it if needed, and brings its tables up to date. */
export function openDatabase(filePath: string) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const connection = new Database(filePath);
  try {
    connection.pragma("journal_mode = WAL");
    connection.pragma("foreign_keys = ON");
    connection.pragma("busy_timeout = 5000");
    const db = drizzle(connection, { schema });
    migrate(db, { migrationsFolder: path.resolve(process.cwd(), "drizzle") });
    return Object.assign(db, { close: () => connection.close() });
  } catch (error) {
    connection.close();
    throw error;
  }
}

export type AppDatabase = ReturnType<typeof openDatabase>;
