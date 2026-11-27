"use client";

import { useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { authClient } from "@/lib/auth-client";

type Category = "Food & drink" | "Shopping" | "Home" | "Transport" | "Travel";
type Transaction = {
  id: number;
  merchant: string;
  category: Category;
  date: string;
  amount: number;
  icon: "coffee" | "cart" | "home" | "car" | "plane";
  color: string;
};

const initialTransactions: Transaction[] = [
  { id: 1, merchant: "Sunday Coffee", category: "Food & drink", date: "Today, 10:42 AM", amount: 8.5, icon: "coffee", color: "peach" },
  { id: 2, merchant: "Market & Co.", category: "Shopping", date: "Today, 9:18 AM", amount: 64.2, icon: "cart", color: "lilac" },
  { id: 3, merchant: "Homebody", category: "Home", date: "Yesterday", amount: 124, icon: "home", color: "mint" },
  { id: 4, merchant: "City rides", category: "Transport", date: "Yesterday", amount: 18.75, icon: "car", color: "blue" },
];

const navItems = [
  { label: "Overview", href: "#overview", icon: "overview" as const },
  { label: "Transactions", href: "#transactions", icon: "transactions" as const },
  { label: "Budgets", href: "#budgets", icon: "budgets" as const },
  { label: "Reports", href: "#spending", icon: "reports" as const },
];

const formatMoney = (amount: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amount);

export function Dashboard({ accountName, accountEmail }: { accountName: string; accountEmail: string }) {
  const router = useRouter();
  const [transactions, setTransactions] = useState(initialTransactions);
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [activeNav, setActiveNav] = useState("Overview");
  const [notice, setNotice] = useState("");
  const filteredTransactions = useMemo(() => {
    const list = [...transactions].reverse().filter((transaction) =>
      `${transaction.merchant} ${transaction.category}`.toLowerCase().includes(query.toLowerCase()),
    );
    return showAll ? list : list.slice(0, 4);
  }, [query, showAll, transactions]);

  function addTransaction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const amount = Number(formData.get("amount"));
    const merchant = String(formData.get("merchant")).trim();
    const category = String(formData.get("category")) as Category;
    const icons: Record<Category, Transaction["icon"]> = {
      "Food & drink": "coffee",
      Shopping: "cart",
      Home: "home",
      Transport: "car",
      Travel: "plane",
    };
    const colors: Record<Category, string> = {
      "Food & drink": "peach",
      Shopping: "lilac",
      Home: "mint",
      Transport: "blue",
      Travel: "mint",
    };
    if (!merchant || !Number.isFinite(amount) || amount <= 0) return;
    setTransactions((current) => [
      ...current,
      {
        id: Date.now(),
        merchant,
        category,
        amount,
        icon: icons[category],
        color: colors[category],
        date: "Just now",
      },
    ]);
    setShowAll(true);
    setModalOpen(false);
    setNotice("Expense added");
    window.setTimeout(() => setNotice(""), 2400);
    event.currentTarget.reset();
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
              onClick={() => setActiveNav(item.label)}
            >
              <Icon name={item.icon} size={19} />
              <span>{item.label}</span>
              {item.label === "Transactions" && <span className="nav-count">{transactions.length}</span>}
            </a>
          ))}
          <a className="nav-link" href="#settings" onClick={() => setNotice("Settings are coming soon")}>
            <Icon name="settings" size={19} /><span>Settings</span>
          </a>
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
              <div className="balance-amount">$12,840<span>.58</span></div>
              <div className="balance-foot">
                <span className="balance-change"><Icon name="arrow" size={13} /> 8.2%</span>
                <span>vs. last month</span>
              </div>
              <div className="balance-decoration" aria-hidden="true"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div>
            </article>
            <article className="metric-card">
              <div className="metric-label"><span className="metric-symbol spent-symbol">↗</span> SPENT THIS MONTH</div>
              <div className="metric-value">$2,486<span>.32</span></div>
              <div className="metric-note"><span className="trend-down">↓ 4.6%</span> <span>from last month</span></div>
              <div className="mini-bars" aria-label="Spending trend"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div>
            </article>
            <article className="metric-card income-card">
              <div className="metric-label"><span className="metric-symbol income-symbol">↙</span> INCOME THIS MONTH</div>
              <div className="metric-value">$4,200<span>.00</span></div>
              <div className="metric-note"><span className="trend-up">↑ 12.0%</span> <span>from last month</span></div>
              <div className="income-track"><span /></div>
              <div className="income-track-label"><span>Monthly goal</span><strong>84%</strong></div>
            </article>
          </section>

          <section className="insights-grid">
            <article className="spending-card" id="spending">
              <div className="section-heading spending-heading">
                <div><span className="section-kicker">YOUR MONEY, IN MOTION</span><h2>Spending overview</h2></div>
                <button className="select-button" type="button" onClick={() => setNotice("Showing May 2024")} >This month <Icon name="chevron" size={15} /></button>
              </div>
              <div className="chart-summary"><strong>$2,486<span>.32</span></strong><span className="chart-compare"><span className="trend-down">↓ 4.6%</span> vs last month</span></div>
              <div className="chart-wrap">
                <div className="chart-axis" aria-hidden="true"><span>$1k</span><span>$750</span><span>$500</span><span>$250</span></div>
                <svg className="spending-chart" viewBox="0 0 760 188" role="img" aria-label="Spending trend over the last four weeks, generally trending down">
                  <defs>
                    <linearGradient id="chartFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#5fc4ae" stopOpacity=".23" /><stop offset="100%" stopColor="#5fc4ae" stopOpacity="0" /></linearGradient>
                  </defs>
                  <path className="chart-gridline" d="M0 22H760M0 66H760M0 110H760M0 154H760" />
                  <path d="M0 123 C32 118 38 102 70 106 S110 124 140 92 S180 55 210 72 S253 108 280 83 S320 94 350 59 S392 44 420 63 S462 96 490 76 S530 35 560 49 S602 72 630 49 S670 27 700 42 S735 61 760 24 L760 170 L0 170Z" fill="url(#chartFill)" />
                  <path d="M0 123 C32 118 38 102 70 106 S110 124 140 92 S180 55 210 72 S253 108 280 83 S320 94 350 59 S392 44 420 63 S462 96 490 76 S530 35 560 49 S602 72 630 49 S670 27 700 42 S735 61 760 24" fill="none" stroke="#57bda8" strokeWidth="3" strokeLinecap="round" />
                  <circle cx="760" cy="24" r="5" fill="#57bda8" stroke="#18211f" strokeWidth="3" />
                </svg>
              </div>
              <div className="chart-dates"><span>Week 1</span><span>Week 2</span><span>Week 3</span><span>Week 4</span><span>Week 5</span></div>
              <div className="chart-legend"><span><i className="legend-dot teal-dot" /> This month</span><span><i className="legend-dot gray-dot" /> Last month</span></div>
            </article>

            <article className="budget-card" id="budgets">
              <div className="section-heading">
                <div><span className="section-kicker">KEEP IT IN BALANCE</span><h2>Monthly budget</h2></div>
                <button className="more-button" type="button" aria-label="Budget options" onClick={() => setNotice("Budget options")}><Icon name="more" size={19} /></button>
              </div>
              <div className="budget-progress">
                <div className="progress-ring" role="img" aria-label="62 percent of monthly budget used"><div><strong>62<span>%</span></strong><small>used so far</small></div></div>
                <div className="budget-total"><span>You&apos;ve spent</span><strong>$2,486</strong><small>of $4,000</small></div>
              </div>
              <div className="budget-status"><span className="status-icon"><Icon name="check" size={15} /></span><span>Right on track<span className="status-note">You&apos;re spending mindfully this month.</span></span></div>
              <a className="text-link" href="#transactions" onClick={() => setActiveNav("Transactions")}>See budget breakdown <span>↗</span></a>
            </article>
          </section>

          <section className="transactions-card" id="transactions">
            <div className="section-heading transactions-heading">
              <div><span className="section-kicker">THE LITTLE THINGS ADD UP</span><h2>Recent transactions</h2></div>
              <button className="view-all-button" type="button" onClick={() => setShowAll((value) => !value)}>{showAll ? "Show less" : "View all"} <span>↗</span></button>
            </div>
            <div className="transaction-table-head"><span>TRANSACTION</span><span>CATEGORY</span><span>DATE</span><span>AMOUNT</span><span /></div>
            {filteredTransactions.length ? filteredTransactions.map((transaction) => (
              <div className="transaction-row" key={transaction.id}>
                <div className="transaction-merchant"><span className={`transaction-icon ${transaction.color}`}><Icon name={transaction.icon} size={18} /></span><strong>{transaction.merchant}</strong></div>
                <span className="transaction-category">{transaction.category}</span>
                <span className="transaction-date">{transaction.date}</span>
                <strong className="transaction-amount">−{formatMoney(transaction.amount)}</strong>
                <button className="more-button row-more" type="button" aria-label={`More options for ${transaction.merchant}`} onClick={() => setNotice(`${transaction.merchant} · ${formatMoney(transaction.amount)}`)}><Icon name="more" size={18} /></button>
              </div>
            )) : <p className="empty-search">No expenses match “{query}”.</p>}
            <div className="transactions-footer"><span>One day at a time.</span><span>Showing {filteredTransactions.length} of {transactions.length}</span></div>
          </section>

          <footer className="page-footer"><span>Made for your peace of mind <span className="footer-heart">♥</span></span><span>YOUR MONEY, YOUR PACE.</span></footer>
        </div>
      </section>

      {notice && <div className="toast" role="status"><span className="toast-check"><Icon name="check" size={14} /></span>{notice}</div>}

      {modalOpen && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setModalOpen(false); }}>
          <section className="expense-modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
            <div className="modal-heading"><div><span className="section-kicker">A LITTLE SPENDING</span><h2 id="modal-title">Add an expense</h2></div><button className="icon-button" type="button" aria-label="Close" onClick={() => setModalOpen(false)}><Icon name="close" size={20} /></button></div>
            <form onSubmit={addTransaction}>
              <label className="field-label">What was it for?<input name="merchant" placeholder="e.g. Lunch with friends" autoFocus required maxLength={60} /></label>
              <div className="form-row">
                <label className="field-label">Amount<input name="amount" type="number" placeholder="0.00" min="0.01" step="0.01" required /></label>
                <label className="field-label">Category<select name="category" defaultValue="Food & drink"><option>Food &amp; drink</option><option>Shopping</option><option>Home</option><option>Transport</option><option>Travel</option></select></label>
              </div>
              <button className="primary-button modal-submit" type="submit"><Icon name="plus" size={17} /> Save expense</button>
              <p className="modal-note"><Icon name="lock" size={14} /> Just for your personal overview.</p>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}
