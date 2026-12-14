import { z } from "zod";
import { authorizeAdmin } from "@/lib/admin";
import { errorResponse, readValidatedJson } from "@/lib/admin-api";
import { adminPermissionIds } from "@/lib/admin-permissions";
import { deleteCustomAdminRole, updateCustomAdminRole } from "@/lib/admin-store";

type RouteParams = { params: Promise<{ roleId: string }> };

const roleSchema = z.object({
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(300).default(""),
  permissions: z.array(z.enum(adminPermissionIds)).max(adminPermissionIds.length),
});

export async function PATCH(request: Request, context: RouteParams) {
  const access = await authorizeAdmin(request, "roles.manage");
  if (access.response) return access.response;
  const { roleId } = await context.params;
  if (!/^[a-z0-9_]{1,48}$/.test(roleId)) return errorResponse("The role identifier is invalid.");
  const body = await readValidatedJson(request, roleSchema);
  if (!body.ok) return body.response;
  try {
    const role = await updateCustomAdminRole({
      principal: access.principal,
      request,
      roleId,
      ...body.data,
    });
    if (!role) return errorResponse("The role was not found.", 404);
    return Response.json({ role });
  } catch (error) {
    if (error instanceof Error && error.message === "Built-in roles cannot be edited. Create a custom role instead.") {
      return errorResponse(error.message, 409);
    }
    console.error("Unable to update admin role:", error);
    return errorResponse("Unable to update the role.", 500);
  }
}

export async function DELETE(request: Request, context: RouteParams) {
  const access = await authorizeAdmin(request, "roles.manage");
  if (access.response) return access.response;
  const { roleId } = await context.params;
  if (!/^[a-z0-9_]{1,48}$/.test(roleId)) return errorResponse("The role identifier is invalid.");
  try {
    const deleted = await deleteCustomAdminRole({
      principal: access.principal,
      request,
      roleId,
    });
    if (!deleted) return errorResponse("The role was not found.", 404);
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof Error && /cannot be deleted|Remove this role/.test(error.message)) {
      return errorResponse(error.message, 409);
    }
    console.error("Unable to delete admin role:", error);
    return errorResponse("Unable to delete the role.", 500);
  }
}
