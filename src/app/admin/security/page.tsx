import { connection } from "next/server";
import { Suspense } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AdminSecurity } from "@/app/admin/admin-security";
import { getAdminPrincipal } from "@/lib/admin";
import { hasAdminPermission } from "@/lib/admin-permissions";
import { adminAuth } from "@/lib/auth";

export default async function AdminSecurityPage() {
  return (
    <Suspense fallback={null}>
      <AuthenticatedAdminSecurityPage />
    </Suspense>
  );
}

async function AuthenticatedAdminSecurityPage() {
  await connection();
  const session = await adminAuth.api.getSession({ headers: await headers() });
  if (!session) redirect("/admin/login");
  const principal = await getAdminPrincipal({
    id: session.user.id,
    email: session.user.email,
    name: session.user.name,
    emailVerified: session.user.emailVerified,
  });
  if (!principal) redirect("/admin/login");
  if (!hasAdminPermission(principal.permissions, "admin.overview.read")) redirect("/admin");
  if (principal.twoFactorEnabled) redirect("/admin");
  return <AdminSecurity email={principal.email} twoFactorEnabled={principal.twoFactorEnabled} />;
}
