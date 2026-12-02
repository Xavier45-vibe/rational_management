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
  await authDatabase.query(`
    CREATE TABLE IF NOT EXISTS morrow_compliance.kyc_documents (
      id text PRIMARY KEY,
      user_id text NOT NULL REFERENCES morrow_auth."user"(id) ON DELETE RESTRICT,
      document_type text NOT NULL CHECK (document_type IN ('receipt', 'invoice', 'proof_of_payment')),
      original_filename varchar(180) NOT NULL,
      content_type text NOT NULL CHECK (content_type IN ('application/pdf', 'image/jpeg', 'image/png')),
      size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 5242880),
      object_key text NOT NULL UNIQUE,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await authDatabase.query(`
    CREATE INDEX IF NOT EXISTS kyc_documents_user_type_idx
    ON morrow_compliance.kyc_documents (user_id, document_type)
  `);
  console.log("Authentication, finance, and KYC tables are ready.");
} finally {
  await authDatabase.end();
}
