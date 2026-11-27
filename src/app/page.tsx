import { Suspense } from "react";
import { headers } from "next/headers";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Dashboard } from "@/components/dashboard";
import { auth } from "@/lib/auth";

export default function Home() {
  return (
    <Suspense
      fallback={
        <main className="app-shell" aria-busy="true">
          <section className="main-panel">
            <div className="dashboard-content"><p>Loading your workspace…</p></div>
          </section>
        </main>
      }
    >
      <AuthenticatedHome />
    </Suspense>
  );
}

async function AuthenticatedHome() {
  await connection();
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");

  return (
    <Dashboard
      accountName={session.user.name || session.user.email.split("@")[0] || "Personal account"}
      accountEmail={session.user.email}
    />
  );
}
