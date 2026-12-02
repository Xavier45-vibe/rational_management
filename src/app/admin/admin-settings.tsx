"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { authClient } from "@/lib/auth-client";

export function AdminSettings({ storageConfigured }: { storageConfigured: boolean }) {
  const router = useRouter();
  const [signOutError, setSignOutError] = useState("");

  async function signOut() {
    const { error: authError } = await authClient.signOut();
    if (authError) {
      setSignOutError(authError.message || "The sign-out request failed.");
      return;
    }
    router.replace("/login");
    router.refresh();
  }

  return (
    <main className="admin-shell">
      <header className="admin-topbar">
        <Link className="brand" href="/">
          <span className="brand-mark"><span /></span><span>Morrow</span>
        </Link>
        <div className="admin-topbar-actions">
          <Link className="secondary-button" href="/admin">Admin overview</Link>
          <Link className="secondary-button" href="/">Back to Morrow</Link>
          <button className="signout-button" type="button" onClick={signOut}>Sign out</button>
        </div>
      </header>
      <div className="admin-content admin-settings-content">
        <div className="admin-heading">
          <div><span className="section-kicker">RESTRICTED ACCESS</span><h1>Admin settings</h1><p>Manage access to previously stored private KYC documents.</p></div>
          <span className="admin-access-label"><Icon name="settings" size={17} /> Allowlisted administrator</span>
        </div>
        {signOutError && <p className="admin-error" role="alert">Couldn&apos;t sign out: {signOutError}</p>}

        <section className="settings-card admin-storage-card" aria-labelledby="storage-title">
          <div className="section-heading">
            <div><span className="section-kicker">PRIVATE FILE STORAGE</span><h2 id="storage-title">Cloudflare R2</h2></div>
            <span className={storageConfigured ? "storage-status storage-status-ready" : "storage-status"}>
              {storageConfigured ? "Settings present" : "Setup required"}
            </span>
          </div>
          <p>{storageConfigured
            ? "Private storage settings are present. Access to existing documents is verified when a file is opened or deleted."
            : "New KYC document uploads are disabled. Configure private R2 access only if you need to open or delete existing stored files."}</p>
          {!storageConfigured && (
            <div className="storage-setup-note">
              <strong>Set these in the local .env.local file, then restart the server:</strong>
              <code>KYC_R2_ACCOUNT_ID</code>
              <code>KYC_R2_ACCESS_KEY_ID</code>
              <code>KYC_R2_SECRET_ACCESS_KEY</code>
              <code>KYC_R2_BUCKET</code>
              <span>Use private bucket credentials with object read and delete permissions. Never expose the access key or secret in browser code or chat.</span>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
