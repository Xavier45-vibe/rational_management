import { Suspense } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { AuthPage } from "@/components/auth-page";
import { getAdminPrincipal } from "@/lib/admin";
import { adminAuth } from "@/lib/auth";

export default function AdminLoginPage() {
  return (
    <Suspense fallback={null}>
      <AuthenticatedAdminLoginPage />
    </Suspense>
  );
}

async function AuthenticatedAdminLoginPage() {
  await connection();
  const session = await adminAuth.api.getSession({ headers: await headers() });
  if (session?.user.emailVerified) {
    const principal = await getAdminPrincipal({
      id: session.user.id,
      email: session.user.email,
      name: session.user.name,
      emailVerified: session.user.emailVerified,
    });
    if (principal?.requiresTwoFactor && !principal.twoFactorEnabled) {
      redirect("/admin/security?setup=required");
    }
    if (principal) redirect("/admin");
    redirect("/");
  }
  return <AuthPage mode="admin-login" />;
}
