import { z } from "zod";
import { authorizeAdmin } from "@/lib/admin";
import { errorResponse, readValidatedJson } from "@/lib/admin-api";
import { updateAdminFeedback } from "@/lib/feedback-store";

type RouteParams = { params: Promise<{ feedbackId: string }> };
const changeSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("reply"), message: z.string().trim().min(1).max(3000) }),
  z.object({ action: z.literal("resolve"), message: z.string().default("") }),
]);

export async function PATCH(request: Request, context: RouteParams) {
  const { feedbackId } = await context.params;
  if (!feedbackId || feedbackId.length > 64) return errorResponse("The feedback identifier is invalid.");
  const body = await readValidatedJson(request, changeSchema, 8192);
  if (!body.ok) return body.response;
  const permission = body.data.action === "reply" ? "feedback.reply" : "feedback.resolve";
  const access = await authorizeAdmin(request, permission);
  if (access.response) return access.response;
  try {
    const updated = await updateAdminFeedback({
      feedbackId,
      action: body.data.action,
      message: body.data.message,
      principal: access.principal,
      request,
    });
    if (!updated) return errorResponse("The feedback item was not found.", 404);
    return Response.json({ ok: true });
  } catch (error) {
    console.error("Unable to update admin feedback:", error);
    return errorResponse("Unable to update the feedback item.", 500);
  }
}
