import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { listExpenseCategories } from "@/lib/admin-category-store";
import { isCustomerSuspended } from "@/lib/admin-store";

export async function GET() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return Response.json({ error: "Sign in to load expense categories." }, { status: 401 });
  if (await isCustomerSuspended(session.user.id)) {
    return Response.json({ error: "This account is suspended. Contact Morrow support." }, { status: 403 });
  }
  return Response.json({ categories: await listExpenseCategories() });
}
