import nextEnv from "@next/env";
import { getLocalDatabaseUrl } from "./local-database-url.mjs";

nextEnv.loadEnvConfig(process.cwd());
process.env.DATABASE_URL = getLocalDatabaseUrl();

const [{ authDatabase, authOptions }, { getMigrations }] = await Promise.all([
  import("../src/lib/auth.ts"),
  import("better-auth/db/migration"),
]);

try {
  await authDatabase.query("CREATE SCHEMA IF NOT EXISTS morrow_auth");
  const migrations = await getMigrations(authOptions);

  if (migrations.unsafeChanges.length > 0) {
    throw new Error(`Unsafe Better Auth migration: ${migrations.unsafeChanges.join("; ")}`);
  }

  await migrations.runMigrations();
  console.log("Better Auth tables are ready in the morrow_auth schema.");
} finally {
  await authDatabase.end();
}
