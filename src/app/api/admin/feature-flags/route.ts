import { z } from "zod";
import { authorizeAdmin } from "@/lib/admin";
import { errorResponse, readValidatedJson } from "@/lib/admin-api";
import { listAdminFeatureFlags, updateAdminFeatureFlag } from "@/lib/admin-store";

const flagSchema = z.object({
  key: z.string().regex(/^[a-z0-9_]{1,80}$/),
  enabled: z.boolean(),
});

export async function GET(request: Request) {
  const access = await authorizeAdmin(request, "feature_flags.manage");
  if (access.response) return access.response;
  return Response.json({ flags: await listAdminFeatureFlags() });
}

export async function PATCH(request: Request) {
  const access = await authorizeAdmin(request, "feature_flags.manage");
  if (access.response) return access.response;
  const body = await readValidatedJson(request, flagSchema, 2048);
  if (!body.ok) return body.response;
  try {
    const updated = await updateAdminFeatureFlag({
      ...body.data,
      principal: access.principal,
      request,
    });
    if (!updated) return errorResponse("The feature flag was not found.", 404);
    return Response.json({ ok: true });
  } catch (error) {
    console.error("Unable to update admin feature flag:", error);
    return errorResponse("Unable to update the feature flag.", 500);
  }
}
