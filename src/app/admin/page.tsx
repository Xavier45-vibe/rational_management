import { Suspense } from "react";
import { connection } from "next/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AdminDashboard } from "@/app/admin/admin-dashboard";
import { isAdminEmail } from "@/lib/admin";
import { auth } from "@/lib/auth";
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
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/admin/login");
  if (!isAdminEmail(session.user.email)) redirect("/");
  const users = await getAdminKycUsers();
  return <AdminDashboard initialUsers={users} />;
}
