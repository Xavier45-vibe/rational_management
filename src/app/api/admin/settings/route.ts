import { z } from "zod";
import { authorizeAdmin } from "@/lib/admin";
import { errorResponse, readValidatedJson } from "@/lib/admin-api";
import {
  getActivityRetentionMonths,
  purgeExpiredActivity,
  updateActivityRetentionMonths,
} from "@/lib/admin-store";

const retentionSchema = z.object({ activityRetentionMonths: z.number().int().min(1).max(60) });

export async function GET(request: Request) {
  const access = await authorizeAdmin(request, "settings.manage");
  if (access.response) return access.response;
  return Response.json({ activityRetentionMonths: await getActivityRetentionMonths() });
}

export async function PATCH(request: Request) {
  const access = await authorizeAdmin(request, "settings.manage");
  if (access.response) return access.response;
  const body = await readValidatedJson(request, retentionSchema, 2048);
  if (!body.ok) return body.response;
  try {
    await updateActivityRetentionMonths({
      months: body.data.activityRetentionMonths,
      principal: access.principal,
      request,
    });
    const purge = await purgeExpiredActivity();
    return Response.json({ ok: true, ...purge });
  } catch (error) {
    console.error("Unable to update admin data retention:", error);
    return errorResponse("Unable to update the data-retention setting.", 500);
  }
}
