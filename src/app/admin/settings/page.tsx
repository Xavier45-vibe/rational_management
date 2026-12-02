import { Suspense } from "react";
import { headers } from "next/headers";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { AdminSettings } from "@/app/admin/admin-settings";
import { isAdminEmail } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { isKycStorageConfigured } from "@/lib/kyc-storage";

export default function AdminSettingsPage() {
  return (
    <Suspense fallback={null}>
      <AuthenticatedAdminSettingsPage />
    </Suspense>
  );
}

async function AuthenticatedAdminSettingsPage() {
  await connection();
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  if (!isAdminEmail(session.user.email)) redirect("/");
  return (
    <AdminSettings
      storageConfigured={isKycStorageConfigured()}
    />
  );
}
