import { Suspense } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { AuthPage } from "@/components/auth-page";
import { getAdminPrincipal } from "@/lib/admin";
import { adminAuth } from "@/lib/auth";

type AdminSignUpPageProps = {
  searchParams: Promise<{ invite?: string }>;
};

export default function AdminSignUpPage({ searchParams }: AdminSignUpPageProps) {
  return (
    <Suspense fallback={null}>
      <AuthenticatedAdminSignUpPage searchParams={searchParams} />
    </Suspense>
  );
}

async function AuthenticatedAdminSignUpPage({ searchParams }: { searchParams: Promise<{ invite?: string }> }) {
  await connection();
  const { invite: inviteToken } = await searchParams;
  const session = await adminAuth.api.getSession({ headers: await headers() });
  if (session?.user.emailVerified) {
    const principal = await getAdminPrincipal({
      id: session.user.id,
      email: session.user.email,
      name: session.user.name,
      emailVerified: session.user.emailVerified,
    });
    if (principal?.requiresTwoFactor && !principal.twoFactorEnabled) redirect("/admin/security?setup=required");
    if (principal) redirect("/admin");
    redirect("/");
  }
  return <AuthPage mode="admin-signup" inviteToken={inviteToken} />;
}
