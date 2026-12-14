"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { defaultFinanceSettings, formatMoney } from "@/lib/finance";
import type { AdminFinanceSummary } from "@/lib/finance-store";
import type { AdminPrincipal } from "@/lib/admin";
import {
  type KycStatus,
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

export function AdminDashboard({
  initialUsers,
  financeSummary,
  principal,
}: {
  initialUsers: AdminKycUser[];
  financeSummary: AdminFinanceSummary;
  principal: AdminPrincipal;
}) {
  const router = useRouter();
  const [users, setUsers] = useState(initialUsers);
  const [signOutError, setSignOutError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<KycStatus | "all">("all");
  const pendingCount = users.filter((user) => user.status === "pending").length;
  const maxMonthlySpend = Math.max(0, ...financeSummary.monthlySpend.map((month) => month.amount));
  const maxCategorySpend = Math.max(0, ...financeSummary.categorySpend.map((category) => category.amount));
  const normalizedSearch = search.trim().toLowerCase();
  const filteredUsers = users.filter((user) => {
    const matchesStatus = statusFilter === "all" || user.status === statusFilter;
    const searchableText = [user.name, user.email, user.legalName, user.phone, user.address]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return matchesStatus && (!normalizedSearch || searchableText.includes(normalizedSearch));
  });

  async function signOut() {
    const response = await fetch("/api/admin/sign-out", { method: "POST" });
    if (!response.ok) {
      setSignOutError("The sign-out request failed.");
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
    <main className="admin-console">
      <aside className="admin-sidebar" aria-label="Admin workspace">
        <Link className="admin-brand" href="/">
          <span className="admin-brand-mark"><span /></span>
          <span className="admin-brand-copy"><strong>Morrow</strong><small>EXPENSE OPERATIONS</small></span>
        </Link>
        <div className="admin-sidebar-divider" />
        <span className="admin-sidebar-label">WORKSPACE</span>
        <nav className="admin-sidebar-nav" aria-label="Admin navigation">
          <a href="#overview" aria-current="page"><Icon name="overview" size={17} />Overview</a>
          <a href="#customer-accounts" onClick={() => setStatusFilter("all")}><Icon name="users" size={17} />Accounts<span>{users.length}</span></a>
          <a href="#review-queue" onClick={() => setStatusFilter("pending")}><Icon name="identity" size={17} />KYC reviews<span>{pendingCount}</span></a>
        </nav>
        <div className="admin-sidebar-note">
          <span className="admin-sidebar-note-icon"><Icon name="lock" size={16} /></span>
          <div><strong>Private workspace</strong><p>Access is limited to authorized administrators.</p></div>
        </div>
      </aside>
      <div className="admin-main">
        <header className="admin-topbar">
          <div className="admin-topbar-context"><span>OPERATIONS</span><span aria-hidden="true">/</span><strong>Overview</strong></div>
          <div className="admin-topbar-actions">
            <span className="admin-access-label"><Icon name="lock" size={15} /> {principal.roles.join(", ") || "Restricted"}</span>
            <Link className="secondary-button" href="/">Visit website</Link>
            <button className="signout-button" type="button" onClick={signOut}>Sign out</button>
          </div>
        </header>
        <div className="admin-content">
          <section className="admin-heading" id="overview">
            <div>
              <span className="section-kicker">EXPENSE MANAGEMENT · ADMIN</span>
              <h1>Expense operations</h1>
              <p>Monitor customer accounts and keep identity reviews moving.</p>
            </div>
            <a className="admin-review-action" href="#review-queue" onClick={() => setStatusFilter("pending")}>
              <Icon name="identity" size={17} /> Review queue <span>{pendingCount}</span>
            </a>
          </section>
          {signOutError && <p className="admin-error" role="alert">Couldn&apos;t sign out: {signOutError}</p>}
          <section className="admin-stats" aria-label="Expense operations metrics">
            <article><span className="admin-stat-icon"><Icon name="users" size={17} /></span><div><span className="admin-stat-label">Customer accounts</span><strong>{users.length}</strong><small>Registered Morrow customers</small></div></article>
            <article><span className="admin-stat-icon admin-stat-icon-green"><Icon name="reports" size={17} /></span><div><span className="admin-stat-label">Spend · {financeSummary.currentMonthLabel}</span><strong>{formatMoney(financeSummary.currentMonthSpend, defaultFinanceSettings)}</strong><small>Income {formatMoney(financeSummary.currentMonthIncome, defaultFinanceSettings)}</small></div></article>
            <article><span className="admin-stat-icon admin-stat-icon-blue"><Icon name="transactions" size={17} /></span><div><span className="admin-stat-label">Expense transactions</span><strong>{financeSummary.currentMonthExpenseCount}</strong><small>Recorded this month</small></div></article>
            <article className="admin-stat-attention"><span className="admin-stat-icon admin-stat-icon-amber"><Icon name="identity" size={17} /></span><div><span className="admin-stat-label">Awaiting review</span><strong>{pendingCount}</strong><small>Pending KYC submissions</small></div></article>
          </section>
          <section className="admin-finance-insights" aria-label="Organization-wide spend analytics">
            <article className="admin-finance-panel admin-spend-trend">
              <div className="admin-finance-panel-heading">
                <div><span className="section-kicker">SPENDING OVER TIME</span><h2>Expense trend</h2></div>
                <span className="admin-period-pill">Last 6 months</span>
              </div>
              <div className="admin-spend-chart">
                {financeSummary.monthlySpend.map((month) => {
                  const height = maxMonthlySpend ? (month.amount / maxMonthlySpend) * 100 : 0;
                  return (
                    <div className="admin-spend-month" key={month.month} aria-label={`${month.label}: ${formatMoney(month.amount, defaultFinanceSettings)}`}>
                      <strong>{formatMoney(month.amount, defaultFinanceSettings)}</strong>
                      <div className="admin-spend-track" aria-hidden="true"><span style={{ height: `${height}%` }} /></div>
                      <span>{month.label}</span>
                    </div>
                  );
                })}
              </div>
              {maxMonthlySpend === 0 && <p className="admin-finance-empty">No expense activity recorded in the last six months.</p>}
              <p className="admin-finance-footnote">Expense transactions only; income and transfers are excluded.</p>
            </article>
            <article className="admin-finance-panel admin-category-spend">
              <div className="admin-finance-panel-heading">
                <div><span className="section-kicker">{financeSummary.currentMonthLabel.toUpperCase()}</span><h2>Spend by category</h2></div>
              </div>
              {financeSummary.categorySpend.length ? (
                <ul className="admin-category-list">
                  {financeSummary.categorySpend.map((item) => {
                    const width = maxCategorySpend ? (item.amount / maxCategorySpend) * 100 : 0;
                    return (
                      <li key={item.category}>
                        <div><span>{item.category}</span><strong>{formatMoney(item.amount, defaultFinanceSettings)}</strong></div>
                        <div className="admin-category-track" aria-hidden="true"><span style={{ width: `${width}%` }} /></div>
                      </li>
                    );
                  })}
                </ul>
              ) : <p className="admin-finance-empty">No expense categories recorded this month.</p>}
              <p className="admin-finance-footnote">Based on customer expense records for this month.</p>
            </article>
          </section>
          <section className="admin-queue-banner" aria-label="Identity review queue status">
            <div className="admin-queue-banner-copy">
              <span className="admin-queue-banner-icon"><Icon name="identity" size={17} /></span>
              <div>
                <span className="admin-queue-banner-label">IDENTITY REVIEW QUEUE</span>
                <h2>{pendingCount ? `${pendingCount} profile${pendingCount === 1 ? "" : "s"} need review` : "You're all caught up"}</h2>
                <p>{pendingCount ? "Review submitted customer details and record an outcome." : "There are no submitted profiles waiting for review."}</p>
              </div>
            </div>
            <a href="#review-queue" onClick={() => setStatusFilter("pending")}>Open review queue <span aria-hidden="true">→</span></a>
          </section>
          <section className="admin-users" id="customer-accounts" aria-labelledby="admin-users-title">
            <div className="admin-users-heading">
              <div><span className="section-kicker">CUSTOMER OPERATIONS</span><h2 id="admin-users-title">Accounts &amp; identity reviews</h2><p>Search customer details and review submitted identity profiles.</p></div>
              <span>{users.length} accounts</span>
            </div>
            <div className="admin-queue-tools" id="review-queue">
              <input
                type="search"
                aria-label="Search customer accounts"
                placeholder="Search name, email, or KYC details"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <select
                aria-label="Filter accounts by KYC status"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value as KycStatus | "all")}
              >
                <option value="all">All review statuses</option>
                <option value="pending">Awaiting review</option>
                <option value="approved">Approved</option>
                <option value="rejected">Needs follow-up</option>
                <option value="not_started">Not started</option>
              </select>
              <span className="admin-result-count" aria-live="polite">{filteredUsers.length} of {users.length} accounts</span>
            </div>
            {filteredUsers.length ? filteredUsers.map((user) => (
              <AdminUserRow key={user.userId} user={user} onReviewed={updateReview} />
            )) : <p className="admin-empty">{users.length ? "No accounts match these search and filter settings." : "No customer accounts yet."}</p>}
            <p className="kyc-disclaimer">KYC statuses record an internal review only. They do not confirm identity against government or financial institution records.</p>
          </section>
        </div>
      </div>
    </main>
  );
}
