import { z } from "zod";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { readValidatedJson } from "@/lib/admin-api";
import { recordActivityEvent } from "@/lib/activity-store";
import { isCustomerSuspended } from "@/lib/admin-store";

const eventDetailsSchema = z.partialRecord(
  z.enum(["action", "result", "entity", "count"]),
  z.union([z.string().max(80), z.number().finite(), z.boolean()]),
).default({});

const eventSchema = z.object({
  sessionId: z.uuid(),
  eventType: z.enum(["page_view", "button_action", "expense_added", "expense_edited", "expense_deleted", "image_uploaded", "search", "filter", "export", "error"]),
  path: z.string().min(1).max(500),
  details: eventDetailsSchema,
});

export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return Response.json({ error: "Sign in to record activity." }, { status: 401 });
  if (await isCustomerSuspended(session.user.id)) {
    return Response.json({ error: "This account is suspended. Contact Morrow support." }, { status: 403 });
  }
  const body = await readValidatedJson(request, eventSchema, 4096);
  if (!body.ok) return body.response;
  let pagePath: string;
  try {
    const url = new URL(body.data.path, request.url);
    if (url.origin !== new URL(request.url).origin) {
      return Response.json({ error: "The activity path is invalid." }, { status: 400 });
    }
    pagePath = url.pathname.slice(0, 200);
  } catch {
    return Response.json({ error: "The activity path is invalid." }, { status: 400 });
  }
  try {
    await recordActivityEvent({
      userId: session.user.id,
      sessionId: body.data.sessionId,
      eventType: body.data.eventType,
      pagePath,
      details: body.data.details,
    });
    return Response.json({ ok: true }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && /consent|session/.test(error.message)) {
      return Response.json({ error: error.message }, { status: 409 });
    }
    console.error("Unable to record customer activity event:", error);
    return Response.json({ error: "Unable to record the activity event." }, { status: 500 });
  }
}
