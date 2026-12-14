import { authorizeAdmin } from "@/lib/admin";
import { errorResponse } from "@/lib/admin-api";
import { markAdminNotificationRead } from "@/lib/admin-store";

type RouteParams = { params: Promise<{ notificationId: string }> };

export async function PATCH(request: Request, context: RouteParams) {
  const access = await authorizeAdmin(request, "notifications.read");
  if (access.response) return access.response;
  const { notificationId } = await context.params;
  if (!notificationId || notificationId.length > 64) return errorResponse("The notification identifier is invalid.");
  const updated = await markAdminNotificationRead(notificationId, access.principal.userId);
  if (!updated) return errorResponse("The notification was not found.", 404);
  return Response.json({ ok: true });
}
