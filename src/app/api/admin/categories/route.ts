import { z } from "zod";
import { authorizeAdmin } from "@/lib/admin";
import { errorResponse, readValidatedJson } from "@/lib/admin-api";
import { createExpenseCategory, listExpenseCategories } from "@/lib/admin-category-store";

const categorySchema = z.object({
  name: z.string().trim().min(2).max(80),
  icon: z.string().regex(/^[a-z0-9_-]{1,40}$/),
});

export async function GET(request: Request) {
  const access = await authorizeAdmin(request, "categories.manage");
  if (access.response) return access.response;
  const includeInactive = new URL(request.url).searchParams.get("includeInactive") === "true";
  return Response.json({ categories: await listExpenseCategories(includeInactive) });
}

export async function POST(request: Request) {
  const access = await authorizeAdmin(request, "categories.manage");
  if (access.response) return access.response;
  const body = await readValidatedJson(request, categorySchema, 4096);
  if (!body.ok) return body.response;
  try {
    const id = await createExpenseCategory({
      ...body.data,
      principal: access.principal,
      request,
    });
    return Response.json({ id }, { status: 201 });
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
    if (code === "23505") return errorResponse("A category with that name or identifier already exists.", 409);
    console.error("Unable to create expense category:", error);
    return errorResponse("Unable to create the expense category.", 500);
  }
}
