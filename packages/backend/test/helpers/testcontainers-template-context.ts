import { randomUUID } from "crypto";

export const TEST_DB_IMAGE = "postgres:16.11-alpine";
export const TEMPLATE_DATABASE_NAME = "componode_migrated_template";
export const MAINTENANCE_DATABASE_NAME = "postgres";

export const TEST_DB_CONTEXT_KEYS = {
  host: "componodeTestDbHost",
  port: "componodeTestDbPort",
  username: "componodeTestDbUsername",
  password: "componodeTestDbPassword",
  templateDatabase: "componodeTestDbTemplateDatabase",
  image: "componodeTestDbImage",
} as const;

export interface SharedTestDbContext {
  host: string;
  port: number;
  username: string;
  password: string;
  templateDatabase: string;
  image: string;
}

declare module "vitest" {
  interface ProvidedContext {
    componodeTestDbHost: string;
    componodeTestDbPort: number;
    componodeTestDbUsername: string;
    componodeTestDbPassword: string;
    componodeTestDbTemplateDatabase: string;
    componodeTestDbImage: string;
  }
}

export function postgresConnectionUri(context: SharedTestDbContext, database: string): string {
  const uri = new URL("postgres://");
  uri.hostname = context.host;
  uri.port = String(context.port);
  uri.username = context.username;
  uri.password = context.password;
  uri.pathname = database;
  return uri.toString();
}

export function quoteIdentifier(identifier: string): string {
  if (Buffer.byteLength(identifier, "utf8") > 63) {
    throw new Error(`PostgreSQL identifier is longer than 63 bytes: ${identifier.length} characters`);
  }
  return `"${identifier.replaceAll('"', '""')}"`;
}

export function newCloneDatabaseName(): string {
  return `itdb_${randomUUID().replaceAll("-", "")}`;
}

let processSharedTestDbContext: SharedTestDbContext | null = null;

export function setProcessSharedTestDbContext(context: SharedTestDbContext): void {
  processSharedTestDbContext = context;
}

export function clearProcessSharedTestDbContext(): void {
  processSharedTestDbContext = null;
}

export function getProcessSharedTestDbContext(): SharedTestDbContext | null {
  return processSharedTestDbContext;
}
