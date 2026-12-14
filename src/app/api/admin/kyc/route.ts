import { z } from "zod";
import { authorizeAdmin } from "@/lib/admin";
import { readValidatedJson } from "@/lib/admin-api";
import { writeAdminAudit } from "@/lib/admin-store";
import { getKycProfile, reviewKycProfile } from "@/lib/kyc-store";

const reviewSchema = z.object({
  userId: z.string().min(1).max(128),
  status: z.enum(["pending", "approved", "rejected"]),
  reviewNote: z.string().max(500),
});

export async function PATCH(request: Request) {
  const access = await authorizeAdmin(request, "kyc.review");
  if (access.response) return access.response;
  const body = await readValidatedJson(request, reviewSchema, 4096);
  if (!body.ok) return body.response;
  try {
    const before = await getKycProfile(body.data.userId);
    const updated = await reviewKycProfile(body.data.userId, body.data.status, body.data.reviewNote);
    if (!updated) {
      return Response.json({ error: "This customer has not submitted a KYC profile." }, { status: 404 });
    }
    await writeAdminAudit({
      principal: access.principal,
      request,
      action: "kyc.reviewed",
      resourceType: "customer_kyc",
      resourceId: body.data.userId,
      beforeValue: { status: before.status, reviewNote: before.reviewNote },
      afterValue: { status: body.data.status, reviewNote: body.data.reviewNote },
    });
    return Response.json({ ok: true });
  } catch (error) {
    console.error("Unable to update admin KYC review:", error);
    return Response.json({ error: "Unable to save the KYC review." }, { status: 500 });
  }
}
