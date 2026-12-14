import { z } from "zod";
import { authorizeAdmin } from "@/lib/admin";
import { getFeedbackScreenshot } from "@/lib/feedback-store";

type RouteParams = { params: Promise<{ feedbackId: string }> };

export async function GET(request: Request, context: RouteParams) {
  const access = await authorizeAdmin(request, "feedback.read");
  if (access.response) return access.response;
  const { feedbackId } = await context.params;
  if (!z.uuid().safeParse(feedbackId).success) {
    return Response.json({ error: "The feedback identifier is invalid." }, { status: 400 });
  }
  const screenshot = await getFeedbackScreenshot(feedbackId);
  if (!screenshot) return Response.json({ error: "No feedback screenshot was found." }, { status: 404 });
  return new Response(new Uint8Array(screenshot.content), {
    headers: {
      "Content-Type": screenshot.content_type,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
