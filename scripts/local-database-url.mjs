import { readFileSync } from "node:fs";

export function getLocalDatabaseUrl() {
  let value = process.env.DATABASE_URL?.trim();

  if (!value) {
    const contents = readFileSync(".env.local", "utf8");
    const line = contents.split(/\r?\n/).find((entry) => /^\s*DATABASE_URL\s*=/.test(entry));

    if (!line) {
      throw new Error("DATABASE_URL is missing from .env.local.");
    }

    value = line.slice(line.indexOf("=") + 1).trim();
    if (
      value.length >= 2 &&
      ["'", '"', "`"].includes(value[0]) &&
      value.at(-1) === value[0]
    ) {
      value = value.slice(1, -1);
    }
  }

  try {
    const url = new URL(value);
    if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
      throw new Error();
    }
  } catch {
    throw new Error("DATABASE_URL in .env.local must be a PostgreSQL connection URL.");
  }

  return value;
}
