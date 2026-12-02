import { Suspense } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { AuthPage } from "@/components/auth-page";
import { isAdminEmail } from "@/lib/admin";
import { auth } from "@/lib/auth";

export default function AdminLoginPage() {
  return (
    <Suspense fallback={null}>
      <AuthenticatedAdminLoginPage />
    </Suspense>
  );
}

async function AuthenticatedAdminLoginPage() {
  await connection();
  const session = await auth.api.getSession({ headers: await headers() });
  if (session) redirect(isAdminEmail(session.user.email) ? "/admin" : "/");
  return <AuthPage mode="admin-login" />;
}
