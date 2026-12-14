import { z } from "zod";
import { authorizeAdmin } from "@/lib/admin";
import { errorResponse, readValidatedJson } from "@/lib/admin-api";
import { reviewCustomerExpense } from "@/lib/admin-expense-store";

type RouteParams = { params: Promise<{ expenseId: string }> };
const reviewSchema = z.object({ status: z.enum(["approved", "rejected", "pending"]) });

export async function PATCH(request: Request, context: RouteParams) {
  const access = await authorizeAdmin(request, "expenses.review");
  if (access.response) return access.response;
  const { expenseId } = await context.params;
  if (!expenseId || expenseId.length > 128) return errorResponse("The expense identifier is invalid.");
  const body = await readValidatedJson(request, reviewSchema, 2048);
  if (!body.ok) return body.response;
  try {
    const updated = await reviewCustomerExpense({
      expenseId,
      status: body.data.status,
      principal: access.principal,
      request,
    });
    if (!updated) return errorResponse("The expense was not found or was deleted.", 404);
    return Response.json({ ok: true });
  } catch (error) {
    console.error("Unable to review customer expense:", error);
    return errorResponse("Unable to review the customer expense.", 500);
  }
}
