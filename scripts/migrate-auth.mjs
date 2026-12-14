import nextEnv from "@next/env";
import { readFile } from "node:fs/promises";
import { getLocalDatabaseUrl } from "./local-database-url.mjs";

nextEnv.loadEnvConfig(process.cwd());
process.env.DATABASE_URL = getLocalDatabaseUrl();

const [{ authDatabase, authOptions, adminAuthOptions }, { getMigrations }] = await Promise.all([
  import("../src/lib/auth.ts"),
  import("better-auth/db/migration"),
]);

try {
  await authDatabase.query("CREATE SCHEMA IF NOT EXISTS morrow_auth");
  const migrations = await getMigrations(authOptions);
  const adminMigrations = await getMigrations(adminAuthOptions);

  const unsafeChanges = [...migrations.unsafeChanges, ...adminMigrations.unsafeChanges];
  if (unsafeChanges.length > 0) {
    throw new Error(`Unsafe Better Auth migration: ${unsafeChanges.join("; ")}`);
  }

  await migrations.runMigrations();
  await adminMigrations.runMigrations();
  await authDatabase.query("CREATE SCHEMA IF NOT EXISTS morrow_finance");
  await authDatabase.query(`
    CREATE TABLE IF NOT EXISTS morrow_finance.user_data (
      user_id text PRIMARY KEY REFERENCES morrow_auth."user"(id) ON DELETE CASCADE,
      data jsonb NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await authDatabase.query("CREATE SCHEMA IF NOT EXISTS morrow_compliance");
  await authDatabase.query(`
    CREATE TABLE IF NOT EXISTS morrow_compliance.user_kyc (
      user_id text PRIMARY KEY REFERENCES morrow_auth."user"(id) ON DELETE CASCADE,
      legal_name varchar(120) NOT NULL,
      date_of_birth date NOT NULL,
      phone varchar(24) NOT NULL,
      address varchar(300) NOT NULL,
      status text NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
      review_note varchar(500) NOT NULL DEFAULT '',
      submitted_at timestamptz NOT NULL DEFAULT now(),
      reviewed_at timestamptz,
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  const governanceSchema = await readFile(new URL("./migrations/admin-governance.sql", import.meta.url), "utf8");
  await authDatabase.query(governanceSchema);
  console.log("Authentication, finance, and KYC tables are ready.");
} finally {
  await authDatabase.end();
}
