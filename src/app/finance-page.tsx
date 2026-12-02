import { Suspense } from "react";
import { headers } from "next/headers";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Dashboard, type FinanceSection } from "@/components/dashboard";
import { isAdminEmail } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { getFinanceData } from "@/lib/finance-store";
import { emptyKycProfile } from "@/lib/kyc";
import { getKycProfile } from "@/lib/kyc-store";
import { isKycStorageConfigured } from "@/lib/kyc-storage";

export function FinancePage({ section }: { section: FinanceSection }) {
  return (
    <Suspense fallback={null}>
      <AuthenticatedFinancePage section={section} />
    </Suspense>
  );
}

async function AuthenticatedFinancePage({
  section,
}: {
  section: FinanceSection;
}) {
  await connection();
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const financeData = await getFinanceData(session.user.id);
  const kycProfile = section === "KYC"
    ? await getKycProfile(session.user.id)
    : emptyKycProfile;

  return (
    <Dashboard
      section={section}
      accountName={session.user.name || session.user.email.split("@")[0] || "My account"}
      accountEmail={session.user.email}
      accountId={session.user.id}
      initialFinanceData={financeData}
      initialKycProfile={kycProfile}
      initialKycStorageConfigured={section === "KYC" && isKycStorageConfigured()}
      isAdmin={isAdminEmail(session.user.email)}
    />
  );
}
