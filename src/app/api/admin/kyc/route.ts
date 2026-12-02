import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { isAdminEmail } from "@/lib/admin";
import { isKycReview } from "@/lib/kyc";
import { reviewKycProfile } from "@/lib/kyc-store";

export async function PATCH(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return Response.json({ error: "Sign in to continue." }, { status: 401 });
  }
  if (!isAdminEmail(session.user.email)) {
    return Response.json({ error: "Admin access is not enabled for this account." }, { status: 403 });
  }

  const body = await request.text();
  if (new TextEncoder().encode(body).byteLength > 4096) {
    return Response.json({ error: "The KYC review request is too large." }, { status: 413 });
  }
  let review: unknown;
  try {
    review = JSON.parse(body);
  } catch {
    return Response.json({ error: "The KYC review request is not valid JSON." }, { status: 400 });
  }
  if (!isKycReview(review)) {
    return Response.json({ error: "Check the selected customer, status, and review note." }, { status: 400 });
  }

  try {
    const updated = await reviewKycProfile(review.userId, review.status, review.reviewNote);
    if (!updated) {
      return Response.json({ error: "This customer has not submitted a KYC profile." }, { status: 404 });
    }
    return Response.json({ ok: true });
  } catch (error) {
    console.error("Unable to update admin KYC review:", error);
    return Response.json({ error: "Unable to save the KYC review." }, { status: 500 });
  }
}
