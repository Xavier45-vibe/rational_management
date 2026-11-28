"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { authClient } from "@/lib/auth-client";
import {
  categories,
  currencyOptions,
  defaultFinanceSettings,
  exportTransactionsCsv,
  formatDate,
  formatMoney,
  isFinanceSettings,
  isTransaction,
  localDateString,
  transactionTypes,
  type Category,
  type FinanceData,
  type FinanceSettings,
  type Transaction,
  type TransactionType,
} from "@/lib/finance";

const navItems = [
  { label: "Overview", href: "#overview", icon: "overview" as const },
  { label: "Transactions", href: "#transactions", icon: "transactions" as const },
  { label: "Budgets", href: "#budgets", icon: "budgets" as const },
  { label: "Reports", href: "#spending", icon: "reports" as const },
  { label: "Settings", href: "#settings", icon: "settings" as const },
];

const categoryColors: Record<Category, string> = {
  "Food & drink": "peach",
  Shopping: "lilac",
  Home: "mint",
  Transport: "blue",
  Travel: "mint",
  Salary: "mint",
  Other: "blue",
};

const categoryIcons: Record<Category, React.ComponentProps<typeof Icon>["name"]> = {
  "Food & drink": "coffee",
  Shopping: "cart",
  Home: "home",
  Transport: "car",
  Travel: "plane",
  Salary: "arrow",
  Other: "more",
};

function getStoredFinance(value: unknown): FinanceData | null {
  if (!value || typeof value !== "object") return null;
  const data = value as Record<string, unknown>;
  if (!isFinanceSettings(data.settings) || !Array.isArray(data.transactions)) return null;
  if (!data.transactions.every(isTransaction)) return null;
  return { settings: data.settings, transactions: data.transactions };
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

export function Dashboard({ accountName, accountEmail }: { accountName: string; accountEmail: string }) {
  const router = useRouter();
  const storageKey = `morrow-finance-v1:${accountEmail.toLowerCase()}`;
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [settings, setSettings] = useState<FinanceSettings>(defaultFinanceSettings);
  const [storageReady, setStorageReady] = useState(false);
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [activeNav, setActiveNav] = useState("Overview");
  const [notice, setNotice] = useState("");
  const [today] = useState(() => localDateString());

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const saved = window.localStorage.getItem(storageKey);
        if (saved) {
          const parsed: unknown = JSON.parse(saved);
          const storedFinance = getStoredFinance(parsed);
          if (!storedFinance) {
            setNotice("Saved finance data could not be read. Defaults are being used.");
          } else {
            setSettings(storedFinance.settings);
            setTransactions(storedFinance.transactions);
          }
        }
      } catch (error) {
        setNotice(
          error instanceof Error
            ? `Couldn't load local data: ${error.message}`
            : "Couldn't load local data.",
        );
      } finally {
        setStorageReady(true);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [storageKey]);

  useEffect(() => {
    if (!storageReady) return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify({ settings, transactions }));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown storage error";
      window.setTimeout(() => setNotice(`Couldn't save local data: ${message}`), 0);
    }
  }, [settings, storageKey, storageReady, transactions]);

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

  const filteredTransactions = useMemo(() => {
    const list = [...transactions].reverse().filter((transaction) =>
      `${transaction.description} ${transaction.category} ${transaction.type} ${transaction.account}`
        .toLowerCase()
        .includes(query.toLowerCase()),
    );
    return showAll ? list : list.slice(0, 4);
  }, [query, showAll, transactions]);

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
      !categories.includes(category) ||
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
    setSettings((current) => ({ ...current, [key]: value }));
  }

  function exportJson() {
    downloadFile(
      "morrow-backup.json",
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

  const initials = accountName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <main className="app-shell" id="overview">
      <aside className="sidebar">
        <Link className="brand" href="/" aria-label="Morrow home">
          <span className="brand-mark"><span /></span>
          <span>morrow<span className="brand-period">.</span></span>
        </Link>

        <div className="workspace-label">WORKSPACE</div>
        <button className="workspace-switch" type="button" onClick={() => setNotice("You’re viewing your personal space")}>
          <span className="workspace-avatar">{initials.slice(0, 1)}</span>
          <span className="workspace-copy"><strong>{accountName}</strong><small>Personal space</small></span>
          <Icon name="chevron" size={16} />
        </button>

        <nav className="side-nav" aria-label="Main navigation">
          <span className="nav-caption">MENU</span>
          {navItems.map((item) => (
            <a
              className={`nav-link ${activeNav === item.label ? "active" : ""}`}
              href={item.href}
              key={item.label}
              onClick={(event) => {
                if (item.label === "Settings") event.preventDefault();
                setActiveNav(item.label);
              }}
            >
              <Icon name={item.icon} size={19} />
              <span>{item.label}</span>
              {item.label === "Transactions" && <span className="nav-count">{transactions.length}</span>}
            </a>
          ))}
          <button className="nav-link mobile-signout" type="button" onClick={signOut}>
            <Icon name="close" size={19} /><span>Sign out</span>
          </button>
        </nav>

        <div className="sidebar-bottom">
          <div className="upgrade-card">
            <div className="upgrade-icon"><Icon name="spark" size={17} /></div>
            <strong>A little more clarity?</strong>
            <p>Get the full picture with monthly insights.</p>
            <button type="button" onClick={() => setNotice("Your monthly insights are on the way")}>Explore insights <span>↗</span></button>
          </div>
          <div className="profile-link">
            <span className="profile-avatar">{initials}</span>
            <span className="profile-name"><strong>{accountName}</strong><small>{accountEmail}</small></span>
            <button className="signout-button" type="button" onClick={signOut}>Sign out</button>
          </div>
        </div>
      </aside>

      <section className="main-panel">
        <header className="topbar">
          <div className="breadcrumb"><span>Personal space</span><span className="breadcrumb-slash">/</span><strong>{activeNav}</strong></div>
          <div className="topbar-actions">
            <label className="search-box">
              <Icon name="search" size={17} />
              <input aria-label="Search transactions" placeholder="Search anything..." value={query} onChange={(event) => { setQuery(event.target.value); setActiveNav("Transactions"); }} />
              <kbd>⌘ K</kbd>
            </label>
            <button className="icon-button notification-button" type="button" aria-label="Notifications" onClick={() => setNotice("You’re all caught up")}>
              <Icon name="bell" size={19} /><span />
            </button>
            <button className="mobile-add" type="button" onClick={() => setModalOpen(true)} aria-label="Add expense"><Icon name="plus" size={19} /></button>
          </div>
        </header>

        <div className="dashboard-content">
          {activeNav === "Settings" ? (
            <section id="settings" className="settings-page" aria-labelledby="settings-title">
              <div className="settings-heading">
                <span className="section-kicker">MAKE IT YOURS</span>
                <h1 id="settings-title">Your money, your rules.</h1>
                <p>These preferences and records stay in this browser and work offline.</p>
              </div>

              <div className="settings-grid">
                <section className="settings-card">
                  <div className="section-heading">
                    <div><span className="section-kicker">DISPLAY</span><h2>Regional preferences</h2></div>
                  </div>
                  <label className="setting-field">Currency
                    <select value={settings.currency} onChange={(event) => updateSettings("currency", event.target.value as FinanceSettings["currency"])}>
                      {currencyOptions.map((option) => <option key={option.code} value={option.code}>{option.label}</option>)}
                    </select>
                  </label>
                  <p className="setting-help">Changing currency updates how amounts are shown; it does not convert existing values.</p>
                  <label className="setting-field">Date format
                    <select value={settings.dateFormat} onChange={(event) => updateSettings("dateFormat", event.target.value as FinanceSettings["dateFormat"])}>
                      <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                      <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                      <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                    </select>
                  </label>
                  <label className="setting-field">Start of week
                    <select value={settings.weekStartsOn} onChange={(event) => updateSettings("weekStartsOn", event.target.value as FinanceSettings["weekStartsOn"])}>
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
                  <label className="setting-field">Opening balance ({settings.currency})
                    <input type="number" min="0" step={settings.decimalPlaces === 0 ? "1" : "0.01"} value={settings.openingBalance} onChange={(event) => updateSettings("openingBalance", Math.max(0, Number(event.target.value) || 0))} />
                  </label>
                  <label className="setting-field">Monthly spending budget ({settings.currency})
                    <input type="number" min="0" step={settings.decimalPlaces === 0 ? "1" : "0.01"} value={settings.monthlyBudget} onChange={(event) => updateSettings("monthlyBudget", Math.max(0, Number(event.target.value) || 0))} />
                  </label>
                  <label className="setting-field">Monthly income goal ({settings.currency})
                    <input type="number" min="0" step={settings.decimalPlaces === 0 ? "1" : "0.01"} value={settings.monthlyIncomeGoal} onChange={(event) => updateSettings("monthlyIncomeGoal", Math.max(0, Number(event.target.value) || 0))} />
                  </label>
                  <label className="setting-field">Default account
                    <input value={settings.defaultAccount} maxLength={40} onChange={(event) => updateSettings("defaultAccount", event.target.value)} />
                  </label>
                  <label className="setting-field">Decimal places
                    <select value={settings.decimalPlaces} onChange={(event) => updateSettings("decimalPlaces", Number(event.target.value) as FinanceSettings["decimalPlaces"])}>
                      <option value={2}>Two decimal places</option>
                      <option value={0}>Whole amounts</option>
                    </select>
                  </label>
                </section>

                <section className="settings-card settings-data-card">
                  <div className="section-heading">
                    <div><span className="section-kicker">PRIVATE BY DEFAULT</span><h2>Local data &amp; backups</h2></div>
                  </div>
                  <p>Your transactions and settings are saved in this browser on this device. They are not synced to a server.</p>
                  <p className="settings-data-count">{transactions.length} transaction{transactions.length === 1 ? "" : "s"} stored locally</p>
                  <div className="settings-export-actions">
                    <button className="primary-button" type="button" onClick={exportCsv}>Export CSV</button>
                    <button className="secondary-button" type="button" onClick={exportJson}>Download JSON backup</button>
                  </div>
                </section>
              </div>
            </section>
          ) : (
          <>
          <section className="welcome-row">
            <div>
              <div className="eyebrow"><span className="live-dot" /> YOUR MONTHLY CHECK-IN</div>
              <h1>A clearer kind of <span>money.</span></h1>
              <p className="welcome-subtitle">A little check-in with your finances.</p>
            </div>
            <button className="primary-button add-expense-button" type="button" onClick={() => setModalOpen(true)}>
              <Icon name="plus" size={18} /> Add expense
            </button>
          </section>

          <section className="summary-grid" aria-label="Monthly summary">
            <article className="balance-card">
              <div className="card-topline"><span>AVAILABLE BALANCE</span><button type="button" className="subtle-icon" aria-label="More balance options" onClick={() => setNotice("Balance details") }><Icon name="more" size={18} /></button></div>
              <div className="balance-amount">{formatMoney(availableBalance, settings)}</div>
              <div className="balance-foot">
                <span className="balance-change"><Icon name="arrow" size={13} /> {transactions.length}</span>
                <span>recorded transactions</span>
              </div>
              <div className="balance-decoration" aria-hidden="true"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div>
            </article>
            <article className="metric-card">
              <div className="metric-label"><span className="metric-symbol spent-symbol">↗</span> SPENT THIS MONTH</div>
              <div className="metric-value">{formatMoney(spentThisMonth, settings)}</div>
              <div className="metric-note"><span>{settings.monthlyBudget > 0 ? `${Math.round((spentThisMonth / settings.monthlyBudget) * 100)}%` : "No budget"}</span><span>of monthly budget</span></div>
              <div className="mini-bars" aria-hidden="true"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div>
            </article>
            <article className="metric-card income-card">
              <div className="metric-label"><span className="metric-symbol income-symbol">↙</span> INCOME THIS MONTH</div>
              <div className="metric-value">{formatMoney(incomeThisMonth, settings)}</div>
              <div className="metric-note"><span className="trend-up">{settings.monthlyIncomeGoal > 0 ? `${Math.round((incomeThisMonth / settings.monthlyIncomeGoal) * 100)}%` : "No goal"}</span> <span>of income goal</span></div>
              <div className="income-track"><span /></div>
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
                <div className="progress-ring" role="img" aria-label={`${Math.round(budgetPercent)} percent of monthly budget used`} style={{ background: `conic-gradient(#62b39a 0 ${budgetPercent}%, #ecf1ec ${budgetPercent}% 100%)` }}><div><strong>{Math.round(budgetPercent)}<span>%</span></strong><small>used so far</small></div></div>
                <div className="budget-total"><span>You&apos;ve spent</span><strong>{formatMoney(spentThisMonth, settings)}</strong><small>of {formatMoney(settings.monthlyBudget, settings)}</small></div>
              </div>
              <div className="budget-status"><span className="status-icon"><Icon name="check" size={15} /></span><span>{spentThisMonth <= settings.monthlyBudget ? "Right on track" : "Budget exceeded"}<span className="status-note">{settings.monthlyBudget > 0 ? `${formatMoney(Math.abs(settings.monthlyBudget - spentThisMonth), settings)} ${spentThisMonth <= settings.monthlyBudget ? "left in this month's budget." : "over this month's budget."}` : "Set a monthly budget in Settings."}</span></span></div>
              <a className="text-link" href="#transactions" onClick={() => setActiveNav("Transactions")}>See budget breakdown <span>↗</span></a>
            </article>
          </section>

          <section className="transactions-card" id="transactions">
            <div className="section-heading transactions-heading">
              <div><span className="section-kicker">THE LITTLE THINGS ADD UP</span><h2>Recent transactions</h2></div>
              <button className="view-all-button" type="button" onClick={() => setShowAll((value) => !value)}>{showAll ? "Show less" : "View all"} <span>↗</span></button>
            </div>
            <div className="transaction-table-head"><span>TRANSACTION</span><span>TYPE / CATEGORY</span><span>ACCOUNT</span><span>DATE</span><span>AMOUNT</span><span /></div>
            {filteredTransactions.length ? filteredTransactions.map((transaction) => (
              <div className="transaction-row" key={transaction.id}>
                <div className="transaction-merchant"><span className={`transaction-icon ${categoryColors[transaction.category]}`}><Icon name={categoryIcons[transaction.category]} size={18} /></span><strong>{transaction.description}</strong></div>
                <span className="transaction-category">{transaction.type} · {transaction.category}</span>
                <span className="transaction-account">{transaction.account}</span>
                <span className="transaction-date">{formatDate(transaction.date, settings.dateFormat)}</span>
                <strong className={`transaction-amount transaction-${transaction.type.toLowerCase()}`}>{transaction.type === "Expense" ? "−" : transaction.type === "Income" ? "+" : "↔"}{formatMoney(transaction.amount, settings)}</strong>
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
                <label className="field-label">Category<select name="category" defaultValue="Food & drink">{categories.map((category) => <option key={category}>{category}</option>)}</select></label>
                <label className="field-label">Date<input name="date" type="date" defaultValue={today} required /></label>
              </div>
              <label className="field-label">Account<input name="account" defaultValue={settings.defaultAccount} required maxLength={40} /></label>
              <button className="primary-button modal-submit" type="submit"><Icon name="plus" size={17} /> Save transaction</button>
              <p className="modal-note"><Icon name="lock" size={14} /> Saved to this browser on this device.</p>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}
