import { Suspense } from "react";
import { connection } from "next/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AdminDashboard } from "@/app/admin/admin-dashboard";
import { getAdminPrincipal } from "@/lib/admin";
import { hasAdminPermission } from "@/lib/admin-permissions";
import { adminAuth } from "@/lib/auth";
import { getAdminFinanceSummary } from "@/lib/finance-store";
import { getAdminKycUsers } from "@/lib/kyc-store";

export default async function AdminPage() {
  return (
    <Suspense fallback={null}>
      <AuthenticatedAdminPage />
    </Suspense>
  );
}

async function AuthenticatedAdminPage() {
  await connection();
  const session = await adminAuth.api.getSession({ headers: await headers() });
  if (!session) redirect("/admin/login");
  const principal = await getAdminPrincipal({
    id: session.user.id,
    email: session.user.email,
    name: session.user.name,
    emailVerified: session.user.emailVerified,
  });
  if (!principal) redirect("/");
  if (principal.requiresTwoFactor && !principal.twoFactorEnabled) redirect("/admin/security?setup=required");
  const [users, financeSummary] = await Promise.all([
    hasAdminPermission(principal.permissions, "kyc.review") ? getAdminKycUsers() : Promise.resolve([]),
    hasAdminPermission(principal.permissions, "reports.read")
      ? getAdminFinanceSummary()
      : Promise.resolve({
          currentMonth: "",
          currentMonthLabel: "",
          currentMonthSpend: 0,
          currentMonthIncome: 0,
          currentMonthExpenseCount: 0,
          monthlySpend: [],
          categorySpend: [],
        }),
  ]);
  return <AdminDashboard initialUsers={users} financeSummary={financeSummary} principal={principal} />;
}
