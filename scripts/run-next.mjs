import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { getLocalDatabaseUrl } from "./local-database-url.mjs";

process.env.DATABASE_URL = getLocalDatabaseUrl();

const nextCli = resolve("node_modules", "next", "dist", "bin", "next");
const nextProcess = spawn(process.execPath, [nextCli, ...process.argv.slice(2)], {
  env: process.env,
  stdio: "inherit",
});

nextProcess.on("error", (error) => {
  console.error("Unable to start Next.js:", error.message);
  process.exitCode = 1;
});

nextProcess.on("exit", (code, signal) => {
  process.exitCode = signal ? 1 : code ?? 1;
});
