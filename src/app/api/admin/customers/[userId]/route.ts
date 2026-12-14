import { z } from "zod";
import { authorizeAdmin } from "@/lib/admin";
import { errorResponse, readValidatedJson } from "@/lib/admin-api";
import { updateCustomerSuspension } from "@/lib/admin-store";

type RouteParams = { params: Promise<{ userId: string }> };
const changeSchema = z.object({
  status: z.enum(["active", "suspended"]),
  reason: z.string().trim().max(500).default(""),
});

export async function PATCH(request: Request, context: RouteParams) {
  const { userId } = await context.params;
  if (!userId || userId.length > 128) return errorResponse("The customer identifier is invalid.");
  const body = await readValidatedJson(request, changeSchema, 4096);
  if (!body.ok) return body.response;
  const permission = body.data.status === "suspended" ? "users.suspend" : "users.reactivate";
  const access = await authorizeAdmin(request, permission);
  if (access.response) return access.response;
  if (body.data.status === "suspended" && !body.data.reason.trim()) {
    return errorResponse("Provide a reason before suspending a customer.");
  }
  try {
    const updated = await updateCustomerSuspension({
      userId,
      suspend: body.data.status === "suspended",
      reason: body.data.reason,
      principal: access.principal,
      request,
    });
    if (!updated) return errorResponse("The customer was not found.", 404);
    return Response.json({ ok: true });
  } catch (error) {
    console.error("Unable to update customer access:", error);
    return errorResponse("Unable to update customer access.", 500);
  }
}
