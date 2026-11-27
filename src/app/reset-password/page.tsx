import { Suspense } from "react";
import { AuthPage } from "@/components/auth-page";

export default function ResetPasswordPage({
  searchParams,
}: PageProps<"/reset-password">) {
  return (
    <Suspense fallback={<main className="auth-page">Opening your reset link…</main>}>
      <ResetPasswordForm searchParams={searchParams} />
    </Suspense>
  );
}

async function ResetPasswordForm({
  searchParams,
}: Pick<PageProps<"/reset-password">, "searchParams">) {
  const { token } = await searchParams;
  return <AuthPage mode="reset" resetToken={typeof token === "string" ? token : undefined} />;
}
