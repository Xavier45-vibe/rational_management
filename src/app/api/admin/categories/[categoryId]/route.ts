import { z } from "zod";
import { authorizeAdmin } from "@/lib/admin";
import { errorResponse, readValidatedJson } from "@/lib/admin-api";
import { deactivateExpenseCategory, updateExpenseCategory } from "@/lib/admin-category-store";

type RouteParams = { params: Promise<{ categoryId: string }> };
const updateSchema = z.object({
  name: z.string().trim().min(2).max(80),
  icon: z.string().regex(/^[a-z0-9_-]{1,40}$/),
  isActive: z.boolean(),
});

export async function PATCH(request: Request, context: RouteParams) {
  const access = await authorizeAdmin(request, "categories.manage");
  if (access.response) return access.response;
  const { categoryId } = await context.params;
  if (!categoryId || categoryId.length > 80) return errorResponse("The category identifier is invalid.");
  const body = await readValidatedJson(request, updateSchema, 4096);
  if (!body.ok) return body.response;
  try {
    const updated = await updateExpenseCategory({
      categoryId,
      ...body.data,
      principal: access.principal,
      request,
    });
    if (!updated) return errorResponse("The category was not found.", 404);
    return Response.json({ ok: true });
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
    if (code === "23505") return errorResponse("A category with that name already exists.", 409);
    console.error("Unable to update expense category:", error);
    return errorResponse("Unable to update the expense category.", 500);
  }
}

export async function DELETE(request: Request, context: RouteParams) {
  const access = await authorizeAdmin(request, "categories.manage");
  if (access.response) return access.response;
  const { categoryId } = await context.params;
  if (!categoryId || categoryId.length > 80) return errorResponse("The category identifier is invalid.");
  try {
    const deactivated = await deactivateExpenseCategory({
      categoryId,
      principal: access.principal,
      request,
    });
    if (!deactivated) return errorResponse("The category was not found.", 404);
    return Response.json({ ok: true, isActive: false });
  } catch (error) {
    console.error("Unable to deactivate expense category:", error);
    return errorResponse("Unable to deactivate the expense category.", 500);
  }
}
