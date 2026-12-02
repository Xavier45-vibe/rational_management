"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { authClient } from "@/lib/auth-client";
import {
  type AdminKycUser,
  type KycReviewStatus,
} from "@/lib/kyc";

function AdminUserRow({
  user,
  onReviewed,
}: {
  user: AdminKycUser;
  onReviewed: (userId: string, status: KycReviewStatus, reviewNote: string) => void;
}) {
  const [status, setStatus] = useState<KycReviewStatus>(
    user.status === "not_started" ? "pending" : user.status,
  );
  const [reviewNote, setReviewNote] = useState(user.reviewNote);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function saveReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/admin/kyc", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: user.userId, status, reviewNote }),
      });
      if (!response.ok) {
        const result = await response.json() as { error?: string };
        throw new Error(result.error || `The server returned ${response.status}.`);
      }
      onReviewed(user.userId, status, reviewNote);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save this review.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <article className="admin-user-card">
      <div className="admin-user-identity">
        <span className="profile-large-avatar">{user.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || "M"}</span>
        <div><strong>{user.name || "Unnamed account"}</strong><span>{user.email}</span></div>
        <span className={`kyc-status kyc-status-${user.status}`}>{user.status.replace("_", " ")}</span>
      </div>
      <dl className="admin-kyc-details">
        <div><dt>Legal name</dt><dd>{user.legalName || "Not submitted"}</dd></div>
        <div><dt>Date of birth</dt><dd>{user.dateOfBirth || "Not submitted"}</dd></div>
        <div><dt>Phone</dt><dd>{user.phone || "Not submitted"}</dd></div>
        <div><dt>Residential address</dt><dd>{user.address || "Not submitted"}</dd></div>
      </dl>
      {user.status !== "not_started" && (
        <form className="admin-review-form" onSubmit={saveReview}>
          <label className="setting-field">Review status
            <select value={status} onChange={(event) => setStatus(event.target.value as KycReviewStatus)}>
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
            </select>
          </label>
          <label className="setting-field">Note for the customer
            <textarea value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} maxLength={500} rows={2} placeholder="Optional review note" />
          </label>
          {error && <p className="admin-error" role="alert">{error}</p>}
          <button className="primary-button" type="submit" disabled={saving}>{saving ? "Saving review…" : "Save review"}</button>
        </form>
      )}
    </article>
  );
}

export function AdminDashboard({ initialUsers }: { initialUsers: AdminKycUser[] }) {
  const router = useRouter();
  const [users, setUsers] = useState(initialUsers);
  const [signOutError, setSignOutError] = useState("");
  const pendingCount = users.filter((user) => user.status === "pending").length;
  const submittedCount = users.filter((user) => user.status !== "not_started").length;

  async function signOut() {
    const { error } = await authClient.signOut();
    if (error) {
      setSignOutError(error.message || "The sign-out request failed.");
      return;
    }
    router.replace("/admin/login");
    router.refresh();
  }

  function updateReview(userId: string, status: KycReviewStatus, reviewNote: string) {
    setUsers((current) => current.map((user) => user.userId === userId
      ? { ...user, status, reviewNote, reviewedAt: new Date().toISOString() }
      : user));
  }

  return (
    <main className="admin-shell">
      <header className="admin-topbar">
        <Link className="brand" href="/">
          <span className="brand-mark"><span /></span><span>Morrow Admin</span>
        </Link>
        <div className="admin-topbar-actions">
          <Link className="secondary-button" href="/">Back to Morrow</Link>
          <button className="signout-button" type="button" onClick={signOut}>Sign out</button>
        </div>
      </header>
      <div className="admin-content">
        <div className="admin-heading">
          <div><span className="section-kicker">RESTRICTED ACCESS</span><h1>Admin</h1><p>Customer accounts and KYC review queue.</p></div>
          <span className="admin-access-label"><Icon name="identity" size={17} /> Allowlisted administrator</span>
        </div>
        {signOutError && <p className="admin-error" role="alert">Couldn&apos;t sign out: {signOutError}</p>}
        <section className="admin-stats" aria-label="Admin overview">
          <article><span>Total accounts</span><strong>{users.length}</strong></article>
          <article><span>KYC submissions</span><strong>{submittedCount}</strong></article>
          <article><span>Awaiting review</span><strong>{pendingCount}</strong></article>
        </section>
        <section className="admin-users" aria-labelledby="admin-users-title">
          <div className="admin-users-heading"><div><span className="section-kicker">CUSTOMER DIRECTORY</span><h2 id="admin-users-title">Accounts &amp; identity reviews</h2></div><span>{users.length} accounts</span></div>
          {users.length ? users.map((user) => (
            <AdminUserRow key={user.userId} user={user} onReviewed={updateReview} />
          )) : <p className="admin-empty">No customer accounts yet.</p>}
          <p className="kyc-disclaimer">KYC statuses record an internal review only. They do not confirm identity against government or financial institution records.</p>
        </section>
      </div>
    </main>
  );
}
