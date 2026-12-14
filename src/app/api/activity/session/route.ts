import { z } from "zod";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { readValidatedJson } from "@/lib/admin-api";
import {
  endActivitySession,
  heartbeatActivitySession,
  resumeActivitySession,
  startActivitySession,
} from "@/lib/activity-store";
import { isCustomerSuspended } from "@/lib/admin-store";

const sessionSchema = z.object({
  action: z.enum(["start", "resume", "heartbeat", "end"]),
  sessionId: z.uuid().optional(),
  reason: z.enum(["logout", "tab_close", "inactivity"]).optional(),
  referrer: z.string().max(2048).optional(),
});

function safeReferrer(value: string | undefined, request: Request): string | null {
  if (!value) return null;
  try {
    return new URL(value, request.url).origin;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return Response.json({ error: "Sign in to record activity." }, { status: 401 });
  if (await isCustomerSuspended(session.user.id)) {
    return Response.json({ error: "This account is suspended. Contact Morrow support." }, { status: 403 });
  }
  const body = await readValidatedJson(request, sessionSchema, 4096);
  if (!body.ok) return body.response;
  const referrer = safeReferrer(body.data.referrer, request);
  try {
    if (body.data.action === "start") {
      const sessionId = await startActivitySession({ userId: session.user.id, request, referrer });
      return Response.json({ sessionId }, { status: 201 });
    }
    if (!body.data.sessionId) {
      return Response.json({ error: "An activity session identifier is required." }, { status: 400 });
    }
    if (body.data.action === "resume") {
      const result = await resumeActivitySession({
        userId: session.user.id,
        sessionId: body.data.sessionId,
        request,
        referrer,
      });
      return Response.json(result);
    }
    if (body.data.action === "heartbeat") {
      const active = await heartbeatActivitySession(session.user.id, body.data.sessionId);
      if (!active) return Response.json({ error: "The activity session has ended." }, { status: 409 });
      return Response.json({ ok: true });
    }
    const ended = await endActivitySession(
      session.user.id,
      body.data.sessionId,
      body.data.reason ?? "tab_close",
    );
    if (!ended) return Response.json({ error: "The activity session was not found." }, { status: 404 });
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof Error && error.message.includes("consent")) {
      return Response.json({ error: error.message }, { status: 403 });
    }
    console.error("Unable to record customer activity session:", error);
    return Response.json({ error: "Unable to record the activity session." }, { status: 500 });
  }
}
