"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { authClient } from "@/lib/auth-client";
import { ActivityPrivacySettings, ActivityTracker } from "@/components/activity-tracker";
import {
  emptyKycProfile,
  type KycProfile,
} from "@/lib/kyc";
import {
  categories,
  defaultFinanceSettings,
  exportTransactionsCsv,
  formatDate,
  formatMoney,
  isFinanceData,
  localDateString,
  transactionTypes,
  type Category,
  type FinanceData,
  type FinanceSettings,
  type Transaction,
  type TransactionType,
} from "@/lib/finance";

let financeSaveQueue: Promise<void> = Promise.resolve();

export type FinanceSection =
  | "Overview"
  | "Transactions"
  | "Budgets"
  | "Reports"
  | "Settings"
  | "KYC"
  | "Profile";

const navItems = [
  { label: "Overview", href: "/", icon: "overview" as const },
  { label: "Transactions", href: "/transactions", icon: "transactions" as const },
  { label: "Budgets", href: "/budgets", icon: "budgets" as const },
  { label: "Reports", href: "/reports", icon: "reports" as const },
  { label: "KYC", href: "/kyc", icon: "identity" as const },
  { label: "Settings", href: "/settings", icon: "settings" as const },
];

const categoryColors: Record<string, string> = {
  "Food & drink": "peach",
  Shopping: "lilac",
  Home: "mint",
  Transport: "blue",
  Travel: "mint",
  Salary: "mint",
  Other: "blue",
};

const categoryIcons: Record<string, React.ComponentProps<typeof Icon>["name"]> = {
  "Food & drink": "coffee",
  Shopping: "cart",
  Home: "home",
  Transport: "car",
  Travel: "plane",
  Salary: "check",
  Other: "more",
};

function getStoredFinance(value: unknown): FinanceData | null {
  if (!value || typeof value !== "object") return null;
  const data = value as Record<string, unknown>;
  if (!data.settings || typeof data.settings !== "object" || !Array.isArray(data.transactions)) return null;
  const normalized = {
    ...data,
    settings: {
      ...(data.settings as Record<string, unknown>),
      currency: "NGN",
    },
  };
  return isFinanceData(normalized) ? normalized : null;
}

function downloadFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function Dashboard({
  section,
  accountName,
  accountEmail,
  accountId,
  initialFinanceData,
  financeVersion,
  initialKycProfile,
}: {
  section: FinanceSection;
  accountName: string;
  accountEmail: string;
  accountId: string;
  initialFinanceData: FinanceData | null;
  financeVersion: string | null;
  initialKycProfile: KycProfile;
}) {
  const router = useRouter();
  const storageKey = `morrow-finance-v1:${accountEmail.toLowerCase()}`;
  const [transactions, setTransactions] = useState<Transaction[]>(initialFinanceData?.transactions ?? []);
  const [expenseCategories, setExpenseCategories] = useState<string[]>(categories);
  const [settings, setSettings] = useState<FinanceSettings>(initialFinanceData?.settings ?? defaultFinanceSettings);
  const [settingsDraft, setSettingsDraft] = useState<FinanceSettings>(initialFinanceData?.settings ?? defaultFinanceSettings);
  const [kycProfile, setKycProfile] = useState(initialKycProfile ?? emptyKycProfile);
  const [financeReady, setFinanceReady] = useState(false);
  const hasLoadedFinance = useRef(false);
  const legacyStorageKey = useRef<string | null>(null);
  const saveRevision = useRef(0);
  const financeVersionRef = useRef(financeVersion);
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notificationsRead, setNotificationsRead] = useState(false);
  const [profileName, setProfileName] = useState(accountName);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isSavingKyc, setIsSavingKyc] = useState(false);
  const [notice, setNotice] = useState("");
  const [today] = useState(() => localDateString());
  const activeNav = section;

  useEffect(() => {
    let active = true;
    void fetch("/api/categories")
      .then(async (response) => {
        const result = await response.json() as { categories?: { name: string }[]; error?: string };
        if (!response.ok) throw new Error(result.error || `The server returned ${response.status}.`);
        return result.categories ?? [];
      })
      .then((items) => {
        if (active && items.length) setExpenseCategories(items.map((item) => item.name));
      })
      .catch((error: unknown) => {
        if (active) setNotice(error instanceof Error ? `Couldn't load expense categories: ${error.message}` : "Couldn't load expense categories.");
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const saved = window.localStorage.getItem(storageKey);
        if (initialFinanceData) {
          if (saved) window.localStorage.removeItem(storageKey);
        } else if (saved) {
          const storedFinance = getStoredFinance(JSON.parse(saved));
          if (!storedFinance) {
            setNotice("Saved browser data could not be read. Defaults are being used.");
          } else {
            setSettings(storedFinance.settings);
            setSettingsDraft(storedFinance.settings);
            setTransactions(storedFinance.transactions);
            legacyStorageKey.current = storageKey;
          }
        }
      } catch (error) {
        setNotice(
          error instanceof Error
            ? `Couldn't read saved browser data: ${error.message}`
            : "Couldn't read saved browser data.",
        );
      } finally {
        setFinanceReady(true);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [initialFinanceData, storageKey]);

  useEffect(() => {
    if (!financeReady) return;
    if (!hasLoadedFinance.current) {
      hasLoadedFinance.current = true;
      if (!legacyStorageKey.current) return;
    }

    const revision = ++saveRevision.current;
    const snapshot = {
      userId: accountId,
      data: { settings, transactions },
    };
    setNotice("Saving to your account...");
    financeSaveQueue = financeSaveQueue
      .then(async () => {
        const response = await fetch("/api/finance", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...snapshot, version: financeVersionRef.current }),
        });
        const result = await response.json() as { version?: string; error?: string };
        if (!response.ok) {
          throw new Error(result.error || `The server returned ${response.status}.`);
        }
        if (!result.version) throw new Error("The server did not confirm the saved data version.");
        financeVersionRef.current = result.version;
        if (revision !== saveRevision.current) return;
        if (legacyStorageKey.current) {
          try {
            window.localStorage.removeItem(legacyStorageKey.current);
            legacyStorageKey.current = null;
          } catch (error) {
            setNotice(
              error instanceof Error
                ? `Your data is saved, but the old browser copy couldn't be removed: ${error.message}`
                : "Your data is saved, but the old browser copy couldn't be removed.",
            );
            return;
          }
        }
        setNotice("Changes saved to your account.");
      })
      .catch((error: unknown) => {
        if (revision === saveRevision.current) {
          setNotice(
            error instanceof Error
              ? `Couldn't save finance data: ${error.message}`
              : "Couldn't save finance data to your account.",
          );
        }
      });
  }, [accountId, financeReady, settings, transactions]);

  const monthKey = today.slice(0, 7);
  const monthlyTransactions = transactions.filter((transaction) => transaction.date.slice(0, 7) === monthKey);
  const spentThisMonth = monthlyTransactions
    .filter((transaction) => transaction.type === "Expense")
    .reduce((total, transaction) => total + transaction.amount, 0);
  const incomeThisMonth = monthlyTransactions
    .filter((transaction) => transaction.type === "Income")
    .reduce((total, transaction) => total + transaction.amount, 0);
  const availableBalance = transactions.reduce((balance, transaction) => {
    if (transaction.type === "Income") return balance + transaction.amount;
    if (transaction.type === "Expense") return balance - transaction.amount;
    return balance;
  }, settings.openingBalance);
  const budgetPercent = settings.monthlyBudget > 0
    ? Math.min(100, (spentThisMonth / settings.monthlyBudget) * 100)
    : 0;
  const incomeGoalPercent = settings.monthlyIncomeGoal > 0
    ? Math.min(100, (incomeThisMonth / settings.monthlyIncomeGoal) * 100)
    : 0;
  const firstOfMonth = new Date(`${monthKey}-01T00:00:00`);
  const firstWeekday = settings.weekStartsOn === "Monday"
    ? (firstOfMonth.getDay() + 6) % 7
    : firstOfMonth.getDay();
  const weeklySpending = Array.from({ length: 6 }, (_, weekIndex) =>
    monthlyTransactions
      .filter((transaction) => {
        if (transaction.type !== "Expense") return false;
        const day = Number(transaction.date.slice(8, 10));
        return Math.floor((day - 1 + firstWeekday) / 7) === weekIndex;
      })
      .reduce((total, transaction) => total + transaction.amount, 0),
  );
  const maxWeeklySpending = Math.max(...weeklySpending, 1);
  const categorySpending = [...new Set([...expenseCategories, ...transactions.map((transaction) => transaction.category)])]
    .filter((category) => category !== "Salary")
    .map((category) => ({
      category,
      amount: monthlyTransactions
        .filter((transaction) => transaction.type === "Expense" && transaction.category === category)
        .reduce((total, transaction) => total + transaction.amount, 0),
    }))
    .filter(({ amount }) => amount > 0)
    .sort((left, right) => right.amount - left.amount);
  const notifications = [
    ...(settings.monthlyBudget > 0 && spentThisMonth > settings.monthlyBudget
      ? [`You are ${formatMoney(spentThisMonth - settings.monthlyBudget, settings)} over your monthly budget.`]
      : settings.monthlyBudget > 0 && budgetPercent >= 80
        ? [`You have used ${Math.round(budgetPercent)}% of your monthly budget.`]
        : []),
    ...(monthlyTransactions.length > 0
      ? [`${monthlyTransactions.length} transaction${monthlyTransactions.length === 1 ? "" : "s"} recorded this month.`]
      : ["No transactions recorded this month yet."]),
  ];

  const filteredTransactions = useMemo(() => {
    const list = [...transactions].reverse().filter((transaction) =>
      `${transaction.description} ${transaction.category} ${transaction.type} ${transaction.account}`
        .toLowerCase()
        .includes(query.toLowerCase()),
    );
    return showAll || section === "Transactions" ? list : list.slice(0, 4);
  }, [query, section, showAll, transactions]);

  function addTransaction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const amount = Number(formData.get("amount"));
    const description = String(formData.get("description") ?? "").trim();
    const category = String(formData.get("category")) as Category;
    const type = String(formData.get("type")) as TransactionType;
    const date = String(formData.get("date") ?? "");
    const account = String(formData.get("account") ?? "").trim();
    if (
      !description ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      !expenseCategories.includes(category) ||
      !transactionTypes.includes(type) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !account
    ) {
      setNotice("Please check the transaction details and try again.");
      return;
    }
    setTransactions((current) => [
      ...current,
      {
        id: crypto.randomUUID(),
        description,
        category,
        amount,
        type,
        date,
        account,
      },
    ]);
    setShowAll(true);
    setModalOpen(false);
    setNotice(`${type} saved`);
    event.currentTarget.reset();
  }

  function updateSettings<K extends keyof FinanceSettings>(key: K, value: FinanceSettings[K]) {
    setSettingsDraft((current) => ({ ...current, [key]: value }));
  }

  function saveSettings() {
    setSettings({ ...settingsDraft, currency: "NGN" });
    setNotice("Settings saved");
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = profileName.trim();
    if (!name) {
      setNotice("Enter a name for your profile.");
      return;
    }

    setIsSavingProfile(true);
    try {
      const { error } = await authClient.updateUser({ name });
      if (error) throw new Error(error.message);
      setProfileName(name);
      setNotice("Profile updated");
      router.refresh();
    } catch (error) {
      setNotice(error instanceof Error ? `Couldn't update profile: ${error.message}` : "Couldn't update profile.");
    } finally {
      setIsSavingProfile(false);
    }
  }

  async function saveKyc(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSavingKyc(true);
    try {
      const { legalName, dateOfBirth, phone, address } = kycProfile;
      const response = await fetch("/api/kyc", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ legalName, dateOfBirth, phone, address }),
      });
      const result = await response.json() as KycProfile & { error?: string };
      if (!response.ok) throw new Error(result.error || `The server returned ${response.status}.`);
      setKycProfile(result);
      setNotice("KYC details submitted for review.");
    } catch (error) {
      setNotice(error instanceof Error ? `Couldn't submit KYC details: ${error.message}` : "Couldn't submit KYC details.");
    } finally {
      setIsSavingKyc(false);
    }
  }

  function exportJson() {
    downloadFile(
      "morrow-finance-backup.json",
      JSON.stringify({ exportedAt: new Date().toISOString(), settings, transactions }, null, 2),
      "application/json",
    );
    setNotice("JSON backup downloaded");
  }

  function exportCsv() {
    downloadFile(
      "morrow-transactions.csv",
      exportTransactionsCsv(transactions, settings),
      "text/csv;charset=utf-8",
    );
    setNotice("CSV export downloaded");
  }

  async function signOut() {
    try {
      const activitySessionId = window.sessionStorage.getItem("morrow-activity-session");
      if (activitySessionId) {
        await fetch("/api/activity/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "end", sessionId: activitySessionId, reason: "logout" }),
        });
        window.sessionStorage.removeItem("morrow-activity-session");
      }
      const { error } = await authClient.signOut();
      if (error) throw new Error(error.message);
      router.replace("/login");
      router.refresh();
    } catch (error) {
      setNotice(
        error instanceof Error
          ? `Couldn't sign out: ${error.message}`
          : "Couldn't sign out.",
      );
    }
  }

  const initials = profileName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <main className="app-shell" id="overview">
      <ActivityTracker />
      <aside className="sidebar">
        <Link className="brand" href="/" aria-label="Morrow home">
          <span className="brand-mark"><span /></span>
          <span>Morrow</span>
        </Link>
        <button className="mobile-signout-top" type="button" onClick={signOut}>Sign out</button>

        <nav className="side-nav" aria-label="Main navigation">
          {navItems.map((item) => (
            <Link
              className={`nav-link ${activeNav === item.label ? "active" : ""}`}
              href={item.href}
              key={item.label}
            >
              <Icon name={item.icon} size={19} />
              <span>{item.label}</span>
              {item.label === "Transactions" && <span className="nav-count">{transactions.length}</span>}
            </Link>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="upgrade-card">
            <div className="upgrade-icon"><Icon name="spark" size={17} /></div>
            <strong>Know where it goes</strong>
            <p>Explore your spending patterns and monthly reports.</p>
            <Link className="insights-link" href="/reports">Explore insights</Link>
            <Link className="insights-link" href="/feedback">Share feedback</Link>
          </div>
          <div className="profile-link">
            <Link className="profile-identity" href="/profile" aria-label="Open profile">
            <span className="profile-avatar">{initials}</span>
            <span className="profile-name"><strong>{profileName}</strong><small>{accountEmail}</small></span>
            </Link>
            <button className="signout-button" type="button" onClick={signOut}>Sign out</button>
          </div>
        </div>
      </aside>

      <section className="main-panel">
        <header className="topbar">
          <div className="breadcrumb"><Link href="/profile">{profileName}</Link><span className="breadcrumb-slash">/</span><strong>{activeNav}</strong></div>
          <div className="topbar-actions">
            {(section === "Overview" || section === "Transactions") && <label className="search-box">
              <Icon name="search" size={17} />
              <input aria-label="Search transactions" data-activity-search="transaction.search" placeholder="Search transactions" value={query} onChange={(event) => { setQuery(event.target.value); if (section !== "Transactions") router.push("/transactions"); }} />
              <kbd>⌘ K</kbd>
            </label>}
            <div className="notification-wrap">
              <button
                className="icon-button notification-button"
                type="button"
                aria-label="Notifications"
                aria-expanded={notificationsOpen}
                onClick={() => {
                  setNotificationsOpen((open) => !open);
                  setNotificationsRead(true);
                }}
              >
                <Icon name="bell" size={19} />
                {!notificationsRead && <span />}
              </button>
              {notificationsOpen && (
                <section className="notification-panel" aria-label="Notifications">
                  <div className="notification-heading">
                    <strong>Notifications</strong>
                    <button type="button" onClick={() => setNotificationsOpen(false)} aria-label="Close notifications"><Icon name="close" size={16} /></button>
                  </div>
                  {notifications.map((notification) => (
                    <p className="notification-item" key={notification}>{notification}</p>
                  ))}
                  <Link href="/budgets" onClick={() => setNotificationsOpen(false)}>View budget</Link>
                </section>
              )}
            </div>
            <button className="mobile-add" type="button" data-activity-action="transaction.create.open" onClick={() => setModalOpen(true)} aria-label="Add expense"><Icon name="plus" size={19} /></button>
          </div>
        </header>

        <div className="dashboard-content">
          {section === "Settings" ? (
            <section id="settings" className="settings-page" aria-labelledby="settings-title">
              <div className="settings-heading">
                <span className="section-kicker">MAKE IT YOURS</span>
                <h1 id="settings-title">Your money, your rules.</h1>
                <p>Your preferences and records are saved to your account and available when you sign in again.</p>
              </div>

              <div className="settings-grid">
                <section className="settings-card">
                  <div className="section-heading">
                    <div><span className="section-kicker">DISPLAY</span><h2>Regional preferences</h2></div>
                  </div>
                  <label className="setting-field">Currency
                    <input value="NGN — Nigerian naira (₦)" readOnly />
                  </label>
                  <p className="setting-help">All amounts are shown in Nigerian naira.</p>
                  <label className="setting-field">Date format
                    <select value={settingsDraft.dateFormat} onChange={(event) => updateSettings("dateFormat", event.target.value as FinanceSettings["dateFormat"])}>
                      <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                      <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                      <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                    </select>
                  </label>
                  <label className="setting-field">Start of week
                    <select value={settingsDraft.weekStartsOn} onChange={(event) => updateSettings("weekStartsOn", event.target.value as FinanceSettings["weekStartsOn"])}>
                      <option>Monday</option>
                      <option>Sunday</option>
                    </select>
                  </label>
                  <label className="setting-field">Monthly budget period
                    <input value="Calendar month (1st to end of month)" readOnly />
                  </label>
                </section>

                <section className="settings-card">
                  <div className="section-heading">
                    <div><span className="section-kicker">YOUR NUMBERS</span><h2>Starting figures</h2></div>
                  </div>
                  <label className="setting-field">Opening balance (NGN)
                    <input type="number" min="0" step={settingsDraft.decimalPlaces === 0 ? "1" : "0.01"} value={settingsDraft.openingBalance} onChange={(event) => updateSettings("openingBalance", Math.max(0, Number(event.target.value) || 0))} />
                  </label>
                  <label className="setting-field">Monthly spending budget (NGN)
                    <input type="number" min="0" step={settingsDraft.decimalPlaces === 0 ? "1" : "0.01"} value={settingsDraft.monthlyBudget} onChange={(event) => updateSettings("monthlyBudget", Math.max(0, Number(event.target.value) || 0))} />
                  </label>
                  <label className="setting-field">Monthly income goal (NGN)
                    <input type="number" min="0" step={settingsDraft.decimalPlaces === 0 ? "1" : "0.01"} value={settingsDraft.monthlyIncomeGoal} onChange={(event) => updateSettings("monthlyIncomeGoal", Math.max(0, Number(event.target.value) || 0))} />
                  </label>
                  <label className="setting-field">Default account
                    <input value={settingsDraft.defaultAccount} maxLength={40} onChange={(event) => updateSettings("defaultAccount", event.target.value)} />
                  </label>
                  <label className="setting-field">Decimal places
                    <select value={settingsDraft.decimalPlaces} onChange={(event) => updateSettings("decimalPlaces", Number(event.target.value) as FinanceSettings["decimalPlaces"])}>
                      <option value={2}>Two decimal places</option>
                      <option value={0}>Whole amounts</option>
                    </select>
                  </label>
                </section>

                <section className="settings-card settings-data-card">
                  <div className="section-heading">
                    <div><span className="section-kicker">PRIVATE BY DEFAULT</span><h2>Account data &amp; backups</h2></div>
                  </div>
                  <p>Your transactions and settings are saved to your account in PostgreSQL and can be accessed across devices.</p>
                  <p className="settings-data-count">{transactions.length} transaction{transactions.length === 1 ? "" : "s"} in your account</p>
                  <div className="settings-export-actions">
                    <button className="primary-button" type="button" data-activity-action="transaction.export.csv" onClick={exportCsv}>Export CSV</button>
                    <button className="secondary-button" type="button" onClick={exportJson}>Download JSON backup</button>
                  </div>
                </section>
                <ActivityPrivacySettings />
              </div>
              <button className="primary-button settings-save-button" type="button" onClick={saveSettings}>Save settings</button>
            </section>
          ) : section === "Profile" ? (
            <section className="settings-page" aria-labelledby="profile-title">
              <div className="settings-heading">
                <span className="section-kicker">ACCOUNT</span>
                <h1 id="profile-title">Your profile</h1>
                <p>Keep your account details up to date.</p>
              </div>
              <form className="settings-card profile-card" onSubmit={saveProfile}>
                <div className="profile-large-avatar">{initials || "DF"}</div>
                <label className="setting-field">Name
                  <input value={profileName} onChange={(event) => setProfileName(event.target.value)} maxLength={80} required />
                </label>
                <label className="setting-field">Email address
                  <input type="email" value={accountEmail} readOnly />
                </label>
                <button className="primary-button" type="submit" disabled={isSavingProfile}>
                  {isSavingProfile ? "Saving profile" : "Save profile"}
                </button>
              </form>
            </section>
          ) : section === "KYC" ? (
            <section className="settings-page kyc-page" aria-labelledby="kyc-title">
              <div className="settings-heading">
                <span className="section-kicker">ACCOUNT VERIFICATION</span>
                <h1 id="kyc-title">Know your customer</h1>
                <p>Share your details for internal review.</p>
              </div>
              <div className="kyc-status-card">
                <span className={`kyc-status kyc-status-${kycProfile.status}`}>{kycProfile.status.replace("_", " ")}</span>
                <p>{kycProfile.status === "approved"
                  ? "Your details have been reviewed by a Morrow administrator."
                  : kycProfile.status === "pending"
                    ? "Your details are awaiting review. You can update your submission below."
                    : kycProfile.status === "rejected"
                      ? "Your submission needs an update. Review the note below and resubmit."
                      : "Your details have not been submitted yet."}</p>
                {kycProfile.reviewNote && <p className="kyc-review-note"><strong>Review note:</strong> {kycProfile.reviewNote}</p>}
              </div>
              <form className="settings-card kyc-form" onSubmit={saveKyc}>
                <label className="setting-field">Legal name
                  <input value={kycProfile.legalName} onChange={(event) => setKycProfile((current) => ({ ...current, legalName: event.target.value }))} autoComplete="name" maxLength={120} required />
                </label>
                <label className="setting-field">Date of birth
                  <input type="date" value={kycProfile.dateOfBirth} onChange={(event) => setKycProfile((current) => ({ ...current, dateOfBirth: event.target.value }))} autoComplete="bday" max={today} required />
                </label>
                <label className="setting-field">Phone number
                  <input type="tel" value={kycProfile.phone} onChange={(event) => setKycProfile((current) => ({ ...current, phone: event.target.value }))} autoComplete="tel" maxLength={24} required />
                </label>
                <label className="setting-field">Residential address
                  <textarea value={kycProfile.address} onChange={(event) => setKycProfile((current) => ({ ...current, address: event.target.value }))} autoComplete="street-address" maxLength={300} rows={3} required />
                </label>
                <p className="kyc-disclaimer">This review does not verify identity against official records. Do not enter your NIN or BVN.</p>
                <button className="primary-button" type="submit" disabled={isSavingKyc}>{isSavingKyc ? "Submitting…" : kycProfile.status === "not_started" ? "Submit for review" : "Update submission"}</button>
              </form>
            </section>
          ) : section === "Transactions" ? (
            <section className="transactions-page" aria-labelledby="transactions-title">
              <div className="settings-heading">
                <span className="section-kicker">YOUR ACTIVITY</span>
                <div className="page-heading-row">
                  <div><h1 id="transactions-title">Transactions</h1><p>Review and search your recorded income and spending.</p></div>
                  <button className="primary-button" type="button" data-activity-action="transaction.create.open" onClick={() => setModalOpen(true)}><Icon name="plus" size={17} /> Add transaction</button>
                </div>
              </div>
              <section className="transactions-card transactions-full">
                <div className="transaction-table-head"><span>TRANSACTION</span><span>TYPE / CATEGORY</span><span>ACCOUNT</span><span>DATE</span><span>AMOUNT</span><span /></div>
                {filteredTransactions.length ? filteredTransactions.map((transaction) => (
                  <div className="transaction-row" key={transaction.id}>
                    <div className="transaction-merchant"><span className={`transaction-icon ${categoryColors[transaction.category] ?? "blue"}`}><Icon name={categoryIcons[transaction.category] ?? "more"} size={18} /></span><strong>{transaction.description}</strong></div>
                    <span className="transaction-category">{transaction.type} · {transaction.category}</span>
                    <span className="transaction-account">{transaction.account}</span>
                    <span className="transaction-date">{formatDate(transaction.date, settings.dateFormat)}</span>
                    <strong className={`transaction-amount transaction-${transaction.type.toLowerCase()}`}>{transaction.type === "Expense" ? "−" : transaction.type === "Income" ? "+" : ""}{formatMoney(transaction.amount, settings)}</strong>
                    <button className="more-button row-more" type="button" aria-label={`Details for ${transaction.description}`} onClick={() => setNotice(`${transaction.description} · ${formatMoney(transaction.amount, settings)}`)}><Icon name="more" size={18} /></button>
                  </div>
                )) : <p className="empty-search">{query ? `No transactions match “${query}”.` : "No transactions yet. Add one to get started."}</p>}
                <div className="transactions-footer"><span>{transactions.length} transaction{transactions.length === 1 ? "" : "s"}</span><span>{formatMoney(spentThisMonth, settings)} spent this month</span></div>
              </section>
            </section>
          ) : section === "Budgets" ? (
            <section className="settings-page" aria-labelledby="budgets-title">
              <div className="settings-heading">
                <span className="section-kicker">PLAN WITH CONFIDENCE</span>
                <div className="page-heading-row">
                  <div><h1 id="budgets-title">Monthly budget</h1><p>Track spending against your monthly limit.</p></div>
                  <Link className="secondary-button" href="/settings">Edit budget settings</Link>
                </div>
              </div>
              <section className="budget-card budget-page-card">
                <div className="budget-progress">
                  <div className="progress-ring" role="img" aria-label={`${Math.round(budgetPercent)} percent of monthly budget used`} style={{ background: `conic-gradient(var(--brand-primary) 0 ${budgetPercent}%, var(--surface-container) ${budgetPercent}% 100%)` }}><div><strong>{Math.round(budgetPercent)}<span>%</span></strong><small>used so far</small></div></div>
                  <div className="budget-total"><span>Spent this month</span><strong>{formatMoney(spentThisMonth, settings)}</strong><small>of {formatMoney(settings.monthlyBudget, settings)}</small></div>
                </div>
                <div className="budget-status"><span className="status-icon"><Icon name="check" size={15} /></span><span>{spentThisMonth <= settings.monthlyBudget ? "Within budget" : "Budget exceeded"}<span className="status-note">{settings.monthlyBudget > 0 ? `${formatMoney(Math.abs(settings.monthlyBudget - spentThisMonth), settings)} ${spentThisMonth <= settings.monthlyBudget ? "remaining this month." : "over this month's limit."}` : "Set a monthly budget in Settings."}</span></span></div>
              </section>
              <section className="settings-card budget-stats">
                <h2>Budget summary</h2>
                <div className="budget-stat-row"><span>Monthly limit</span><strong>{formatMoney(settings.monthlyBudget, settings)}</strong></div>
                <div className="budget-stat-row"><span>Available to spend</span><strong>{formatMoney(Math.max(0, settings.monthlyBudget - spentThisMonth), settings)}</strong></div>
                <div className="budget-stat-row"><span>Income received this month</span><strong>{formatMoney(incomeThisMonth, settings)}</strong></div>
              </section>
            </section>
          ) : section === "Reports" ? (
            <section className="settings-page" aria-labelledby="reports-title">
              <div className="settings-heading">
                <span className="section-kicker">YOUR MONTH IN VIEW</span>
                <h1 id="reports-title">Spending report</h1>
                <p>Monthly totals are calculated from your recorded transactions.</p>
              </div>
              <section className="spending-card report-card">
                <div className="section-heading"><div><span className="section-kicker">THIS MONTH</span><h2>Weekly spending</h2></div></div>
                <div className="chart-summary"><strong>{formatMoney(spentThisMonth, settings)}</strong><span className="chart-compare">total expenses</span></div>
                <div className="weekly-chart report-weekly-chart" aria-label="Weekly expenses this month">
                  {weeklySpending.map((amount, index) => (
                    <div className="weekly-chart-column" key={index} title={`Week ${index + 1}: ${formatMoney(amount, settings)}`}>
                      <span className="weekly-chart-value">{amount > 0 ? formatMoney(amount, settings) : ""}</span>
                      <div className="weekly-chart-track"><i style={{ height: `${amount === 0 ? 2 : Math.max(4, (amount / maxWeeklySpending) * 100)}%` }} /></div>
                      <span className="weekly-chart-label">Week {index + 1}</span>
                    </div>
                  ))}
                </div>
              </section>
              <section className="settings-card report-categories">
                <h2>Spending by category</h2>
                {categorySpending.length ? categorySpending.map(({ category, amount }) => (
                  <div className="category-report-row" key={category}>
                    <span>{category}</span><div className="category-report-track"><i style={{ width: `${(amount / categorySpending[0].amount) * 100}%` }} /></div><strong>{formatMoney(amount, settings)}</strong>
                  </div>
                )) : <p className="empty-search">Add expenses to see your spending categories.</p>}
              </section>
            </section>
          ) : (
          <>
          <section className="welcome-row">
            <div>
              <div className="eyebrow"><span className="live-dot" /> YOUR MONTHLY CHECK-IN</div>
              <h1>A clearer kind of <span>money.</span></h1>
              <p className="welcome-subtitle">A little check-in with your finances.</p>
            </div>
            <button className="primary-button add-expense-button" type="button" data-activity-action="transaction.create.open" onClick={() => setModalOpen(true)}>
              <Icon name="plus" size={18} /> Add expense
            </button>
          </section>

          <section className="summary-grid" aria-label="Monthly summary">
            <article className="balance-card">
              <div className="card-topline"><span>AVAILABLE BALANCE</span><button type="button" className="subtle-icon" aria-label="More balance options" onClick={() => setNotice("Balance details") }><Icon name="more" size={18} /></button></div>
              <div className="balance-amount">{formatMoney(availableBalance, settings)}</div>
              <div className="balance-foot">
                <span className="balance-change">{transactions.length}</span>
                <span>recorded transactions</span>
              </div>
              <div className="balance-decoration" aria-hidden="true"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div>
            </article>
            <article className="metric-card">
              <div className="metric-label"><span className="metric-symbol spent-symbol">−</span> SPENT THIS MONTH</div>
              <div className="metric-value">{formatMoney(spentThisMonth, settings)}</div>
              <div className="metric-note"><span>{settings.monthlyBudget > 0 ? `${Math.round((spentThisMonth / settings.monthlyBudget) * 100)}%` : "No budget"}</span><span>of monthly budget</span></div>
              <div className="mini-bars" aria-label="Weekly expenses">
                {weeklySpending.map((amount, index) => (
                  <i key={index} style={{ height: `${amount === 0 ? 2 : Math.max(4, (amount / maxWeeklySpending) * 100)}%` }} />
                ))}
              </div>
            </article>
            <article className="metric-card income-card">
              <div className="metric-label"><span className="metric-symbol income-symbol">+</span> INCOME THIS MONTH</div>
              <div className="metric-value">{formatMoney(incomeThisMonth, settings)}</div>
              <div className="metric-note"><span className="trend-up">{settings.monthlyIncomeGoal > 0 ? `${Math.round((incomeThisMonth / settings.monthlyIncomeGoal) * 100)}%` : "No goal"}</span> <span>of income goal</span></div>
              <div className="income-track"><span style={{ width: `${incomeGoalPercent}%` }} /></div>
              <div className="income-track-label"><span>Monthly goal</span><strong>{Math.round(incomeGoalPercent)}%</strong></div>
            </article>
          </section>

          <section className="insights-grid">
            <article className="spending-card" id="spending">
              <div className="section-heading spending-heading">
                <div><span className="section-kicker">YOUR MONEY, IN MOTION</span><h2>Spending overview</h2></div>
                <span className="select-button">{new Intl.DateTimeFormat("en-NG", { month: "long", year: "numeric" }).format(new Date(`${monthKey}-01T00:00:00`))}</span>
              </div>
              <div className="chart-summary"><strong>{formatMoney(spentThisMonth, settings)}</strong><span className="chart-compare">Expenses recorded this month</span></div>
              <div className="weekly-chart" aria-label="Weekly expenses this month">
                {weeklySpending.map((amount, index) => (
                  <div className="weekly-chart-column" key={index} title={`Week ${index + 1}: ${formatMoney(amount, settings)}`}>
                    <span className="weekly-chart-value">{amount > 0 ? formatMoney(amount, settings) : ""}</span>
                    <div className="weekly-chart-track"><i style={{ height: `${amount === 0 ? 2 : Math.max(4, (amount / maxWeeklySpending) * 100)}%` }} /></div>
                    <span className="weekly-chart-label">W{index + 1}</span>
                  </div>
                ))}
              </div>
              <div className="chart-legend"><span><i className="legend-dot teal-dot" /> Weekly expenses</span></div>
            </article>

            <article className="budget-card" id="budgets">
              <div className="section-heading">
                <div><span className="section-kicker">KEEP IT IN BALANCE</span><h2>Monthly budget</h2></div>
                <button className="more-button" type="button" aria-label="Budget options" onClick={() => setNotice("Budget options")}><Icon name="more" size={19} /></button>
              </div>
              <div className="budget-progress">
                <div className="progress-ring" role="img" aria-label={`${Math.round(budgetPercent)} percent of monthly budget used`} style={{ background: `conic-gradient(var(--brand-primary) 0 ${budgetPercent}%, var(--surface-container) ${budgetPercent}% 100%)` }}><div><strong>{Math.round(budgetPercent)}<span>%</span></strong><small>used so far</small></div></div>
                <div className="budget-total"><span>You&apos;ve spent</span><strong>{formatMoney(spentThisMonth, settings)}</strong><small>of {formatMoney(settings.monthlyBudget, settings)}</small></div>
              </div>
              <div className="budget-status"><span className="status-icon"><Icon name="check" size={15} /></span><span>{spentThisMonth <= settings.monthlyBudget ? "Right on track" : "Budget exceeded"}<span className="status-note">{settings.monthlyBudget > 0 ? `${formatMoney(Math.abs(settings.monthlyBudget - spentThisMonth), settings)} ${spentThisMonth <= settings.monthlyBudget ? "left in this month's budget." : "over this month's budget."}` : "Set a monthly budget in Settings."}</span></span></div>
              <Link className="text-link" href="/budgets">See budget breakdown</Link>
            </article>
          </section>

          <section className="transactions-card" id="transactions">
            <div className="section-heading transactions-heading">
              <div><span className="section-kicker">THE LITTLE THINGS ADD UP</span><h2>Recent transactions</h2></div>
              <Link className="view-all-button" href="/transactions">View all transactions</Link>
            </div>
            <div className="transaction-table-head"><span>TRANSACTION</span><span>TYPE / CATEGORY</span><span>ACCOUNT</span><span>DATE</span><span>AMOUNT</span><span /></div>
            {filteredTransactions.length ? filteredTransactions.map((transaction) => (
              <div className="transaction-row" key={transaction.id}>
                <div className="transaction-merchant"><span className={`transaction-icon ${categoryColors[transaction.category] ?? "blue"}`}><Icon name={categoryIcons[transaction.category] ?? "more"} size={18} /></span><strong>{transaction.description}</strong></div>
                <span className="transaction-category">{transaction.type} · {transaction.category}</span>
                <span className="transaction-account">{transaction.account}</span>
                <span className="transaction-date">{formatDate(transaction.date, settings.dateFormat)}</span>
                <strong className={`transaction-amount transaction-${transaction.type.toLowerCase()}`}>{transaction.type === "Expense" ? "−" : transaction.type === "Income" ? "+" : ""}{formatMoney(transaction.amount, settings)}</strong>
                <button className="more-button row-more" type="button" aria-label={`More options for ${transaction.description}`} onClick={() => setNotice(`${transaction.description} · ${formatMoney(transaction.amount, settings)}`)}><Icon name="more" size={18} /></button>
              </div>
            )) : <p className="empty-search">{query ? `No transactions match “${query}”.` : "No transactions yet. Add one to get started."}</p>}
            <div className="transactions-footer"><span>One day at a time.</span><span>Showing {filteredTransactions.length} of {transactions.length}</span></div>
          </section>

          <footer className="page-footer"><span>Made for your peace of mind <span className="footer-heart">♥</span></span><span>YOUR MONEY, YOUR PACE.</span></footer>
          </>
          )}
        </div>
      </section>

      {notice && <div className="toast" role="status"><span className="toast-check"><Icon name="check" size={14} /></span>{notice}</div>}

      {modalOpen && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setModalOpen(false); }}>
          <section className="expense-modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
            <div className="modal-heading"><div><span className="section-kicker">RECORD YOUR MONEY</span><h2 id="modal-title">Add a transaction</h2></div><button className="icon-button" type="button" aria-label="Close" onClick={() => setModalOpen(false)}><Icon name="close" size={20} /></button></div>
            <form onSubmit={addTransaction}>
              <label className="field-label">Description<input name="description" placeholder="e.g. Lunch with friends" autoFocus required maxLength={60} /></label>
              <div className="form-row">
                <label className="field-label">Amount ({settings.currency})<input name="amount" type="number" placeholder="0.00" min="0.01" step={settings.decimalPlaces === 0 ? "1" : "0.01"} required /></label>
                <label className="field-label">Type<select name="type" defaultValue="Expense">{transactionTypes.map((type) => <option key={type}>{type}</option>)}</select></label>
              </div>
              <div className="form-row">
                <label className="field-label">Category<select name="category" defaultValue={expenseCategories[0] ?? "Other"}>{expenseCategories.map((category) => <option key={category}>{category}</option>)}</select></label>
                <label className="field-label">Date<input name="date" type="date" defaultValue={today} required /></label>
              </div>
              <label className="field-label">Account<input name="account" defaultValue={settings.defaultAccount} required maxLength={40} /></label>
              <button className="primary-button modal-submit" type="submit" data-activity-action="transaction.create.submit"><Icon name="plus" size={17} /> Save transaction</button>
              <p className="modal-note"><Icon name="lock" size={14} /> Saved to your account.</p>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}
