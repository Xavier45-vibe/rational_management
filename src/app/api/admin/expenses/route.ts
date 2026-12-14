import { z } from "zod";
import { authorizeAdmin } from "@/lib/admin";
import { errorResponse, readValidatedJson } from "@/lib/admin-api";
import { createCustomerExpense, listAdminExpenses } from "@/lib/admin-expense-store";
import { notifyAdminPermission } from "@/lib/admin-store";

const expenseSchema = z.object({
  userId: z.string().min(1).max(128),
  title: z.string().trim().min(1).max(60),
  amount: z.number().finite().positive().max(999999999999999),
  category: z.string().trim().min(1).max(80),
  date: z.iso.date(),
  notes: z.string().max(2000).default(""),
  status: z.enum(["pending", "approved", "rejected"]).default("pending"),
});

export async function GET(request: Request) {
  const access = await authorizeAdmin(request, "expenses.read");
  if (access.response) return access.response;
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId") ?? undefined;
  const status = url.searchParams.get("status") ?? undefined;
  if (status && !["pending", "approved", "rejected"].includes(status)) {
    return errorResponse("The expense status filter is invalid.");
  }
  const includeDeleted = url.searchParams.get("includeDeleted") === "true";
  const limitValue = Number(url.searchParams.get("limit") ?? 100);
  const limit = Number.isInteger(limitValue) ? Math.min(Math.max(limitValue, 1), 200) : 100;
  const expenses = await listAdminExpenses({ userId, status, includeDeleted, limit });
  return Response.json({ expenses });
}

export async function POST(request: Request) {
  const access = await authorizeAdmin(request, "expenses.create");
  if (access.response) return access.response;
  const body = await readValidatedJson(request, expenseSchema, 8192);
  if (!body.ok) return body.response;
  try {
    const expense = await createCustomerExpense({
      input: body.data,
      principal: access.principal,
      request,
    });
    await notifyAdminPermission("notifications.read", "expense.created", {
      expenseId: expense.id,
      customerId: body.data.userId,
    });
    return Response.json({ expense }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && /customer|suspended/i.test(error.message)) {
      return errorResponse(error.message, 404);
    }
    console.error("Unable to create customer expense:", error);
    return errorResponse("Unable to create the customer expense.", 500);
  }
}
