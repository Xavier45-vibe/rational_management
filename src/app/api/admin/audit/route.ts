import { authorizeAdmin } from "@/lib/admin";
import { listAdminAuditLogs } from "@/lib/admin-store";

export async function GET(request: Request) {
  const access = await authorizeAdmin(request, "audit.read");
  if (access.response) return access.response;
  return Response.json({ entries: await listAdminAuditLogs(200) });
}
