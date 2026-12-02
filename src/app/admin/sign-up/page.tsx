import { Suspense } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { AuthPage } from "@/components/auth-page";
import { isAdminEmail } from "@/lib/admin";
import { auth } from "@/lib/auth";

export default function AdminSignUpPage() {
  return (
    <Suspense fallback={null}>
      <AuthenticatedAdminSignUpPage />
    </Suspense>
  );
}

async function AuthenticatedAdminSignUpPage() {
  await connection();
  const session = await auth.api.getSession({ headers: await headers() });
  if (session) redirect(isAdminEmail(session.user.email) ? "/admin" : "/");
  return <AuthPage mode="admin-signup" />;
}
