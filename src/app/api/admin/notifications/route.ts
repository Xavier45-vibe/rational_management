import { authorizeAdmin } from "@/lib/admin";
import { listAdminNotifications } from "@/lib/admin-store";

export async function GET(request: Request) {
  const access = await authorizeAdmin(request, "notifications.read");
  if (access.response) return access.response;
  return Response.json({ notifications: await listAdminNotifications(access.principal.userId) });
}
