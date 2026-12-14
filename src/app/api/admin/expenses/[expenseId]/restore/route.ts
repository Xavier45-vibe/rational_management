import { authorizeAdmin } from "@/lib/admin";
import { errorResponse } from "@/lib/admin-api";
import { restoreCustomerExpense } from "@/lib/admin-expense-store";

type RouteParams = { params: Promise<{ expenseId: string }> };

export async function POST(request: Request, context: RouteParams) {
  const access = await authorizeAdmin(request, "expenses.restore");
  if (access.response) return access.response;
  const { expenseId } = await context.params;
  if (!expenseId || expenseId.length > 128) return errorResponse("The expense identifier is invalid.");
  try {
    const expense = await restoreCustomerExpense({
      expenseId,
      principal: access.principal,
      request,
    });
    if (!expense) return errorResponse("The deleted expense was not found.", 404);
    return Response.json({ expense });
  } catch (error) {
    if (error instanceof Error && /ledger|category/.test(error.message)) return errorResponse(error.message, 409);
    console.error("Unable to restore customer expense:", error);
    return errorResponse("Unable to restore the customer expense.", 500);
  }
}
