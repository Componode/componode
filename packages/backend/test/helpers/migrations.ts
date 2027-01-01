import { promises as fs } from "fs";
import { dirname, join } from "path";
import { fileURLToPath, pathToFileURL } from "url";
import type { Kysely } from "kysely";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const migrationsPath = join(__dirname, "..", "..", "src", "db", "migrations");

export async function listMigrationFiles(): Promise<string[]> {
  const files = await fs.readdir(migrationsPath);
  return files.filter((file) => file.endsWith(".ts") || file.endsWith(".js")).sort();
}

export function getMigrationsPath(): string {
  return migrationsPath;
}

export async function runAllMigrations(db: Kysely<unknown>): Promise<number> {
  const migrationFiles = await listMigrationFiles();

  for (const file of migrationFiles) {
    const mod = await import(pathToFileURL(join(migrationsPath, file)).href);
    if (mod.up) {
      await mod.up(db);
    }
  }

  return migrationFiles.length;
}
