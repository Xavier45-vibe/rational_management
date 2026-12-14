import { z } from "zod";
import { authorizeAdmin } from "@/lib/admin";
import { errorResponse } from "@/lib/admin-api";
import { listAdminActivity } from "@/lib/activity-store";

const querySchema = z.object({ sessionId: z.uuid().optional() });

export async function GET(request: Request) {
  const timeline = await authorizeAdmin(request, "activity.read");
  const technical = await authorizeAdmin(request, "activity.technical");
  if (timeline.response && technical.response) return timeline.response;
  const url = new URL(request.url);
  const parsed = querySchema.safeParse({ sessionId: url.searchParams.get("sessionId") ?? undefined });
  if (!parsed.success) return errorResponse("The activity session filter is invalid.");
  const principal = timeline.principal ?? technical.principal;
  if (!principal) return Response.json({ error: "Admin access is required." }, { status: 403 });
  const result = await listAdminActivity({
    sessionId: parsed.data.sessionId,
    canReadTimeline: !timeline.response,
    canReadTechnical: !technical.response,
    canSeeFullIdentity: principal.permissions.includes("users.read"),
  });
  return Response.json(result);
}
