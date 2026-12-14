import { z } from "zod";
import { authorizeAdmin } from "@/lib/admin";
import { readValidatedJson, errorResponse } from "@/lib/admin-api";
import { adminPermissionIds } from "@/lib/admin-permissions";
import { createCustomAdminRole, listAdminRoles } from "@/lib/admin-store";

const roleSchema = z.object({
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(300).default(""),
  permissions: z.array(z.enum(adminPermissionIds)).max(adminPermissionIds.length),
});

export async function GET(request: Request) {
  const access = await authorizeAdmin(request, "roles.read");
  if (access.response) return access.response;
  return Response.json({ roles: await listAdminRoles(), permissions: adminPermissionIds });
}

export async function POST(request: Request) {
  const access = await authorizeAdmin(request, "roles.manage");
  if (access.response) return access.response;
  const body = await readValidatedJson(request, roleSchema);
  if (!body.ok) return body.response;
  try {
    const role = await createCustomAdminRole({
      principal: access.principal,
      request,
      ...body.data,
    });
    return Response.json({ role }, { status: 201 });
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
    if (code === "23505") return errorResponse("A role with that name already exists.", 409);
    if (error instanceof Error && error.message === "Choose a different custom role name.") {
      return errorResponse(error.message, 409);
    }
    console.error("Unable to create admin role:", error);
    return errorResponse("Unable to create the role.", 500);
  }
}
