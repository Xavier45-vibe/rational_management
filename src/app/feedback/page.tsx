import { connection } from "next/server";
import { Suspense } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { FeedbackForm } from "@/app/feedback/feedback-form";
import { auth } from "@/lib/auth";
import { isCustomerSuspended } from "@/lib/admin-store";

export default async function FeedbackPage() {
  return (
    <Suspense fallback={null}>
      <AuthenticatedFeedbackPage />
    </Suspense>
  );
}

async function AuthenticatedFeedbackPage() {
  await connection();
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  if (await isCustomerSuspended(session.user.id)) redirect("/account-suspended");
  return <FeedbackForm name={session.user.name} />;
}
