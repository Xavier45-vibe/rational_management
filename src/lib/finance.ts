export type CurrencyCode = "NGN";
export type TransactionType = "Expense" | "Income" | "Transfer";
export type Category = "Food & drink" | "Shopping" | "Home" | "Transport" | "Travel" | "Salary" | "Other";
export type DateFormat = "DD/MM/YYYY" | "MM/DD/YYYY" | "YYYY-MM-DD";

export type Transaction = {
  id: string;
  description: string;
  category: Category;
  date: string;
  amount: number;
  type: TransactionType;
  account: string;
};

export type FinanceSettings = {
  currency: CurrencyCode;
  dateFormat: DateFormat;
  weekStartsOn: "Monday" | "Sunday";
  defaultAccount: string;
  openingBalance: number;
  monthlyBudget: number;
  monthlyIncomeGoal: number;
  decimalPlaces: 0 | 2;
};

export type FinanceData = {
  settings: FinanceSettings;
  transactions: Transaction[];
};

export const defaultFinanceSettings: FinanceSettings = {
  currency: "NGN",
  dateFormat: "DD/MM/YYYY",
  weekStartsOn: "Monday",
  defaultAccount: "Cash",
  openingBalance: 0,
  monthlyBudget: 150_000,
  monthlyIncomeGoal: 0,
  decimalPlaces: 2,
};

export const transactionTypes: TransactionType[] = ["Expense", "Income", "Transfer"];

export const categories: Category[] = [
  "Food & drink",
  "Shopping",
  "Home",
  "Transport",
  "Travel",
  "Salary",
  "Other",
];

export function isFinanceSettings(value: unknown): value is FinanceSettings {
  if (!value || typeof value !== "object") return false;
  const settings = value as Record<string, unknown>;
  return (
    settings.currency === "NGN" &&
    ["DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD"].includes(String(settings.dateFormat)) &&
    ["Monday", "Sunday"].includes(String(settings.weekStartsOn)) &&
    typeof settings.defaultAccount === "string" &&
    settings.defaultAccount.length <= 40 &&
    typeof settings.openingBalance === "number" &&
    Number.isFinite(settings.openingBalance) &&
    settings.openingBalance >= 0 &&
    typeof settings.monthlyBudget === "number" &&
    Number.isFinite(settings.monthlyBudget) &&
    settings.monthlyBudget >= 0 &&
    typeof settings.monthlyIncomeGoal === "number" &&
    Number.isFinite(settings.monthlyIncomeGoal) &&
    settings.monthlyIncomeGoal >= 0 &&
    (settings.decimalPlaces === 0 || settings.decimalPlaces === 2)
  );
}

export function isTransaction(value: unknown): value is Transaction {
  if (!value || typeof value !== "object") return false;
  const transaction = value as Record<string, unknown>;
  const date = typeof transaction.date === "string" ? new Date(`${transaction.date}T00:00:00.000Z`) : null;
  return (
    typeof transaction.id === "string" &&
    transaction.id.length > 0 &&
    typeof transaction.description === "string" &&
    transaction.description.trim().length > 0 &&
    transaction.description.length <= 60 &&
    categories.includes(transaction.category as Category) &&
    typeof transaction.date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(transaction.date) &&
    date !== null &&
    Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === transaction.date &&
    typeof transaction.amount === "number" &&
    Number.isFinite(transaction.amount) &&
    transaction.amount > 0 &&
    transactionTypes.includes(transaction.type as TransactionType) &&
    typeof transaction.account === "string" &&
    transaction.account.trim().length > 0 &&
    transaction.account.length <= 40
  );
}

export function isFinanceData(value: unknown): value is FinanceData {
  if (!value || typeof value !== "object") return false;
  const data = value as Record<string, unknown>;
  return (
    isFinanceSettings(data.settings) &&
    Array.isArray(data.transactions) &&
    data.transactions.every(isTransaction)
  );
}

export function formatMoney(amount: number, settings: FinanceSettings): string {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: settings.currency,
    minimumFractionDigits: settings.decimalPlaces,
    maximumFractionDigits: settings.decimalPlaces,
  }).format(amount);
}

export function formatDate(date: string, format: DateFormat): string {
  const [year, month, day] = date.split("-");
  if (format === "YYYY-MM-DD") return `${year}-${month}-${day}`;
  if (format === "MM/DD/YYYY") return `${month}/${day}/${year}`;
  return `${day}/${month}/${year}`;
}

export function localDateString(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function exportTransactionsCsv(transactions: Transaction[], settings: FinanceSettings): string {
  const escape = (value: string | number) => `"${String(value).replaceAll('"', '""')}"`;
  const rows = [
    ["Date", "Description", "Type", "Category", "Account", `Amount (${settings.currency})`],
    ...transactions.map((transaction) => [
      formatDate(transaction.date, settings.dateFormat),
      transaction.description,
      transaction.type,
      transaction.category,
      transaction.account,
      transaction.amount.toFixed(settings.decimalPlaces),
    ]),
  ];
  return rows.map((row) => row.map(escape).join(",")).join("\r\n");
}
