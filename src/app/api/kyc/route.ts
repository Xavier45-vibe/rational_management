import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { isKycSubmission } from "@/lib/kyc";
import { getKycProfile, submitKycProfile } from "@/lib/kyc-store";
import { isCustomerSuspended } from "@/lib/admin-store";

export async function GET() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return Response.json({ error: "Sign in to view your KYC profile." }, { status: 401 });
  }
  if (await isCustomerSuspended(session.user.id)) {
    return Response.json({ error: "This account is suspended. Contact Morrow support." }, { status: 403 });
  }
  return Response.json(await getKycProfile(session.user.id));
}

export async function PUT(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return Response.json({ error: "Sign in to submit your KYC profile." }, { status: 401 });
  }
  if (await isCustomerSuspended(session.user.id)) {
    return Response.json({ error: "This account is suspended. Contact Morrow support." }, { status: 403 });
  }

  const body = await request.text();
  if (new TextEncoder().encode(body).byteLength > 4096) {
    return Response.json({ error: "The KYC submission is too large." }, { status: 413 });
  }
  let submission: unknown;
  try {
    submission = JSON.parse(body);
  } catch {
    return Response.json({ error: "The KYC request is not valid JSON." }, { status: 400 });
  }
  if (!isKycSubmission(submission)) {
    return Response.json({ error: "Check the name, date of birth, phone number, and address." }, { status: 400 });
  }

  try {
    await submitKycProfile(session.user.id, submission);
    return Response.json(await getKycProfile(session.user.id));
  } catch (error) {
    console.error("Unable to save KYC profile:", error);
    return Response.json({ error: "Unable to save your KYC profile." }, { status: 500 });
  }
}
