import { Suspense } from "react";
import { headers } from "next/headers";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Dashboard, type FinanceSection } from "@/components/dashboard";
import { auth } from "@/lib/auth";
import { getFinanceSnapshot } from "@/lib/finance-store";
import { emptyKycProfile } from "@/lib/kyc";
import { getKycProfile } from "@/lib/kyc-store";
import { isCustomerSuspended } from "@/lib/admin-store";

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
  if (await isCustomerSuspended(session.user.id)) redirect("/account-suspended");
  const financeSnapshot = await getFinanceSnapshot(session.user.id);
  const kycProfile = section === "KYC"
    ? await getKycProfile(session.user.id)
    : emptyKycProfile;

  return (
    <Dashboard
      section={section}
      accountName={session.user.name || session.user.email.split("@")[0] || "My account"}
      accountEmail={session.user.email}
      accountId={session.user.id}
      initialFinanceData={financeSnapshot.data}
      financeVersion={financeSnapshot.version}
      initialKycProfile={kycProfile}
    />
  );
}
