import { authorizeAdmin } from "@/lib/admin";
import { listAdminCustomers } from "@/lib/admin-store";

export async function GET(request: Request) {
  const fullAccess = await authorizeAdmin(request, "users.read");
  if (!fullAccess.response) {
    const customers = await listAdminCustomers({ limited: false, limit: 200 });
    return Response.json({ customers, limited: false });
  }
  const limitedAccess = await authorizeAdmin(request, "users.limited_read");
  if (limitedAccess.response) return fullAccess.response;
  const customers = await listAdminCustomers({ limited: true, limit: 200 });
  return Response.json({ customers, limited: true });
}
