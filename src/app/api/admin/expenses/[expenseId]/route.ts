import { z } from "zod";
import { authorizeAdmin } from "@/lib/admin";
import { errorResponse, readValidatedJson } from "@/lib/admin-api";
import { softDeleteCustomerExpense, updateCustomerExpense } from "@/lib/admin-expense-store";

type RouteParams = { params: Promise<{ expenseId: string }> };

const updateSchema = z.object({
  title: z.string().trim().min(1).max(60),
  amount: z.number().finite().positive().max(999999999999999),
  category: z.string().trim().min(1).max(80),
  date: z.iso.date(),
  notes: z.string().max(2000).default(""),
  status: z.enum(["pending", "approved", "rejected"]),
});

export async function PATCH(request: Request, context: RouteParams) {
  const access = await authorizeAdmin(request, "expenses.update");
  if (access.response) return access.response;
  const { expenseId } = await context.params;
  if (!expenseId || expenseId.length > 128) return errorResponse("The expense identifier is invalid.");
  const body = await readValidatedJson(request, updateSchema, 8192);
  if (!body.ok) return body.response;
  try {
    const expense = await updateCustomerExpense({
      expenseId,
      input: body.data,
      principal: access.principal,
      request,
    });
    if (!expense) return errorResponse("The expense was not found or was deleted.", 404);
    return Response.json({ expense });
  } catch (error) {
    if (error instanceof Error && error.message.includes("ledger")) return errorResponse(error.message, 409);
    console.error("Unable to update customer expense:", error);
    return errorResponse("Unable to update the customer expense.", 500);
  }
}

export async function DELETE(request: Request, context: RouteParams) {
  const access = await authorizeAdmin(request, "expenses.delete");
  if (access.response) return access.response;
  const { expenseId } = await context.params;
  if (!expenseId || expenseId.length > 128) return errorResponse("The expense identifier is invalid.");
  const deleted = await softDeleteCustomerExpense({
    expenseId,
    principal: access.principal,
    request,
  });
  if (!deleted) return errorResponse("The expense was not found or was already deleted.", 404);
  return Response.json({ ok: true, restoreAvailable: true });
}
