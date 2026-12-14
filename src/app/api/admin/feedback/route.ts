import { authorizeAdmin } from "@/lib/admin";
import { listAdminFeedback } from "@/lib/feedback-store";

export async function GET(request: Request) {
  const access = await authorizeAdmin(request, "feedback.read");
  if (access.response) return access.response;
  const entries = await listAdminFeedback({
    fullIdentity: access.principal.permissions.includes("users.read"),
    limit: 200,
  });
  return Response.json({ entries });
}
