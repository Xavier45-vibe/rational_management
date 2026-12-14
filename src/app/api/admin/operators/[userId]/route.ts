import { z } from "zod";
import { authorizeAdmin } from "@/lib/admin";
import { errorResponse, readValidatedJson } from "@/lib/admin-api";
import { updateAdminOperator } from "@/lib/admin-store";

type RouteParams = { params: Promise<{ userId: string }> };

const updateSchema = z.object({
  status: z.enum(["active", "suspended", "revoked"]),
  roles: z.array(z.string().regex(/^[a-z0-9_]{1,48}$/)).max(20),
});

export async function PATCH(request: Request, context: RouteParams) {
  const access = await authorizeAdmin(request, "admin.operators.manage");
  if (access.response) return access.response;
  const { userId } = await context.params;
  if (!userId || userId.length > 128) return errorResponse("The administrator identifier is invalid.");
  const body = await readValidatedJson(request, updateSchema);
  if (!body.ok) return body.response;
  try {
    const updated = await updateAdminOperator({
      principal: access.principal,
      request,
      userId,
      ...body.data,
    });
    if (!updated) return errorResponse("The administrator was not found.", 404);
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof Error && /Super Admin|roles do not exist/.test(error.message)) {
      return errorResponse(error.message, 409);
    }
    console.error("Unable to update administrator access:", error);
    return errorResponse("Unable to update administrator access.", 500);
  }
}
