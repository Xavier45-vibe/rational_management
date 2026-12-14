import { authorizeAdmin } from "@/lib/admin";
import { authDatabase } from "@/lib/auth";

export async function GET(request: Request) {
  const access = await authorizeAdmin(request, "health.read");
  if (access.response) return access.response;
  const started = Date.now();
  await authDatabase.query("SELECT 1");
  return Response.json({
    api: "healthy",
    database: "healthy",
    checkedAt: new Date().toISOString(),
    databaseLatencyMs: Date.now() - started,
  });
}
