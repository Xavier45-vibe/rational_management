import { z } from "zod";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { readValidatedJson } from "@/lib/admin-api";
import { getActivityConsent, setActivityConsent } from "@/lib/activity-store";
import { isCustomerSuspended } from "@/lib/admin-store";

const consentSchema = z.object({ granted: z.boolean() });

async function getCustomerId(): Promise<{ userId: string; response?: never } | { userId?: never; response: Response }> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return { response: Response.json({ error: "Sign in to manage privacy settings." }, { status: 401 }) };
  if (await isCustomerSuspended(session.user.id)) {
    return { response: Response.json({ error: "This account is suspended. Contact Morrow support." }, { status: 403 }) };
  }
  return { userId: session.user.id };
}

export async function GET() {
  const customer = await getCustomerId();
  if (customer.response) return customer.response;
  return Response.json(await getActivityConsent(customer.userId));
}

export async function PUT(request: Request) {
  const customer = await getCustomerId();
  if (customer.response) return customer.response;
  const body = await readValidatedJson(request, consentSchema, 2048);
  if (!body.ok) return body.response;
  return Response.json(await setActivityConsent(customer.userId, body.data.granted));
}
