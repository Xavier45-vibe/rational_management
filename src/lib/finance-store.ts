import "server-only";
import { authDatabase } from "@/lib/auth";
import { isFinanceData, type Category, type FinanceData } from "@/lib/finance";
import type { PoolClient } from "pg";

export type AdminFinanceSummary = {
  currentMonth: string;
  currentMonthLabel: string;
  currentMonthSpend: number;
  currentMonthIncome: number;
  currentMonthExpenseCount: number;
  monthlySpend: { month: string; label: string; amount: number }[];
  categorySpend: { category: Category; amount: number }[];
};

export async function getFinanceData(userId: string): Promise<FinanceData | null> {
  const result = await authDatabase.query<{ data: unknown }>(
    "SELECT data FROM morrow_finance.user_data WHERE user_id = $1",
    [userId],
  );
  const data = result.rows[0]?.data;
  if (data === undefined) return null;
  if (!isFinanceData(data)) {
    throw new Error("Stored finance data is invalid.");
  }
  return data;
}

export async function getFinanceSnapshot(userId: string): Promise<{ data: FinanceData | null; version: string | null }> {
  const result = await authDatabase.query<{ data: unknown; version: string }>(
    `SELECT data, updated_at::text AS version
     FROM morrow_finance.user_data
     WHERE user_id = $1`,
    [userId],
  );
  const row = result.rows[0];
  if (!row) return { data: null, version: null };
  if (!isFinanceData(row.data)) throw new Error("Stored finance data is invalid.");
  return { data: row.data, version: row.version };
}

export class FinanceVersionConflictError extends Error {
  constructor() {
    super("Finance data changed in another session. Refresh before saving again.");
    this.name = "FinanceVersionConflictError";
  }
}

async function syncExpenseIndex(client: PoolClient, userId: string, data: FinanceData) {
  const categoriesResult = await client.query<{ id: string; name: string }>(
    "SELECT id, name FROM morrow_finance.expense_categories WHERE is_active",
  );
  const categoryIds = new Map(categoriesResult.rows.map((category) => [category.name, category.id]));
  const expenses = data.transactions.filter((transaction) => transaction.type === "Expense");
  const expenseIds: string[] = [];
  for (const transaction of expenses) {
    const categoryId = categoryIds.get(transaction.category);
    if (!categoryId) throw new Error(`The expense category "${transaction.category}" is not active.`);
    const result = await client.query(
      `INSERT INTO morrow_finance.expenses
         (id, user_id, title, amount, currency, category_id, expense_date, notes, status, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7::date, '', 'approved', $2, $2)
       ON CONFLICT (id) DO UPDATE
       SET title = EXCLUDED.title,
           amount = EXCLUDED.amount,
           currency = EXCLUDED.currency,
           category_id = EXCLUDED.category_id,
           expense_date = EXCLUDED.expense_date,
           updated_by = EXCLUDED.updated_by,
           updated_at = now(),
           deleted_at = NULL
       WHERE morrow_finance.expenses.user_id = EXCLUDED.user_id
       RETURNING id`,
      [
        transaction.id,
        userId,
        transaction.description,
        String(transaction.amount),
        data.settings.currency,
        categoryId,
        transaction.date,
      ],
    );
    if (result.rowCount !== 1) {
      throw new Error("A transaction identifier is already in use by another account.");
    }
    expenseIds.push(transaction.id);
  }
  await client.query(
    `UPDATE morrow_finance.expenses
     SET deleted_at = now(), updated_at = now(), updated_by = $1
     WHERE user_id = $1
       AND deleted_at IS NULL
       AND id <> ALL($2::text[])`,
    [userId, expenseIds],
  );
}

export async function saveFinanceData(
  userId: string,
  data: FinanceData,
  expectedVersion: string | null,
): Promise<string> {
  if (!isFinanceData(data)) {
    throw new Error("Finance data failed validation.");
  }
  const client = await authDatabase.connect();
  try {
    await client.query("BEGIN");
    const current = await client.query<{ version: string }>(
      `SELECT updated_at::text AS version
       FROM morrow_finance.user_data
       WHERE user_id = $1
       FOR UPDATE`,
      [userId],
    );
    const currentVersion = current.rows[0]?.version ?? null;
    if (currentVersion !== expectedVersion) throw new FinanceVersionConflictError();

    const saved = await client.query<{ version: string }>(
      `INSERT INTO morrow_finance.user_data (user_id, data, updated_at)
       VALUES ($1, $2::jsonb, now())
       ON CONFLICT (user_id)
       DO UPDATE SET data = EXCLUDED.data, updated_at = now()
       RETURNING updated_at::text AS version`,
      [userId, JSON.stringify(data)],
    );
    await syncExpenseIndex(client, userId, data);
    await client.query("COMMIT");
    return saved.rows[0].version;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function getAdminFinanceSummary(now = new Date()): Promise<AdminFinanceSummary> {
  const today = now.toISOString().slice(0, 10);
  const currentMonth = today.slice(0, 7);
  const firstMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1))
    .toISOString()
    .slice(0, 7);
  const result = await authDatabase.query<{
    month: string;
    category: string;
    type: "Expense" | "Income";
    transaction_count: string;
    total_amount: string;
  }>(
    `SELECT substring(entry.value ->> 'date' from 1 for 7) AS month,
            entry.value ->> 'category' AS category,
            entry.value ->> 'type' AS type,
            count(*)::text AS transaction_count,
            sum((entry.value ->> 'amount')::numeric)::text AS total_amount
     FROM morrow_finance.user_data AS finance_data
     CROSS JOIN LATERAL jsonb_array_elements(finance_data.data -> 'transactions') AS entry(value)
     WHERE entry.value ->> 'date' >= $1
       AND entry.value ->> 'date' <= $2
       AND entry.value ->> 'type' IN ('Expense', 'Income')
     GROUP BY month, category, type`,
    [`${firstMonth}-01`, today],
  );

  const months = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5 + index, 1));
    const month = date.toISOString().slice(0, 7);
    return {
      month,
      label: new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" }).format(date),
      amount: 0,
    };
  });
  const monthlySpendByMonth = new Map(months.map(({ month }) => [month, 0]));
  const categorySpendByName = new Map<Category, number>();
  let currentMonthSpend = 0;
  let currentMonthIncome = 0;
  let currentMonthExpenseCount = 0;

  for (const row of result.rows) {
    const amount = Number(row.total_amount);
    const count = Number(row.transaction_count);
    if (!Number.isFinite(amount) || amount < 0 || !Number.isSafeInteger(count) || count < 0) {
      throw new Error("Stored finance aggregates are invalid.");
    }

    if (row.type === "Expense") {
      const currentTotal = monthlySpendByMonth.get(row.month);
      if (currentTotal !== undefined) monthlySpendByMonth.set(row.month, currentTotal + amount);
      if (row.month === currentMonth) {
        currentMonthSpend += amount;
        currentMonthExpenseCount += count;
        const category = row.category;
        if (!category) throw new Error("Stored expense category is invalid.");
        categorySpendByName.set(category, (categorySpendByName.get(category) ?? 0) + amount);
      }
    } else if (row.month === currentMonth) {
      currentMonthIncome += amount;
    }
  }

  return {
    currentMonth,
    currentMonthLabel: new Intl.DateTimeFormat("en", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(`${currentMonth}-01T00:00:00.000Z`)),
    currentMonthSpend,
    currentMonthIncome,
    currentMonthExpenseCount,
    monthlySpend: months.map((month) => ({
      ...month,
      amount: monthlySpendByMonth.get(month.month) ?? 0,
    })),
    categorySpend: [...categorySpendByName.entries()]
      .map(([category, amount]) => ({ category, amount }))
      .sort((left, right) => right.amount - left.amount),
  };
}
