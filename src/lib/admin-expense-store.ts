import "server-only";
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { authDatabase } from "@/lib/auth";
import { defaultFinanceSettings, isFinanceData, type Category, type FinanceData, type Transaction } from "@/lib/finance";
import type { AdminPrincipal } from "@/lib/admin";
import { writeAdminAuditWithClient } from "@/lib/admin-store";

async function findCategoryId(client: PoolClient, name: string, activeOnly = true): Promise<string | null> {
  const result = await client.query<{ id: string }>(
    `SELECT id FROM morrow_finance.expense_categories
     WHERE lower(name) = lower($1) AND ($2::boolean = false OR is_active)
     LIMIT 1`,
    [name, activeOnly],
  );
  return result.rows[0]?.id ?? null;
}

export type AdminExpenseInput = {
  userId: string;
  title: string;
  amount: number;
  category: Category;
  date: string;
  notes: string;
  status: "pending" | "approved" | "rejected";
};

async function getFinanceDataForUpdate(client: PoolClient, userId: string): Promise<FinanceData> {
  const result = await client.query<{ data: unknown }>(
    "SELECT data FROM morrow_finance.user_data WHERE user_id = $1 FOR UPDATE",
    [userId],
  );
  const data = result.rows[0]?.data;
  if (data === undefined) return { settings: defaultFinanceSettings, transactions: [] };
  if (!isFinanceData(data)) throw new Error("The customer's stored finance data is invalid.");
  return data;
}

async function saveFinanceDataWithClient(client: PoolClient, userId: string, data: FinanceData) {
  await client.query(
    `INSERT INTO morrow_finance.user_data (user_id, data, updated_at)
     VALUES ($1, $2::jsonb, now())
     ON CONFLICT (user_id) DO UPDATE
     SET data = EXCLUDED.data, updated_at = now()`,
    [userId, JSON.stringify(data)],
  );
}

async function assertCustomerExists(client: PoolClient, userId: string) {
  const result = await client.query(
    `SELECT 1 FROM morrow_auth."user" AS customer
     WHERE customer.id = $1
       AND NOT EXISTS (
         SELECT 1 FROM morrow_admin.customer_suspensions AS suspension
         WHERE suspension.user_id = customer.id AND suspension.reactivated_at IS NULL
       )
     LIMIT 1`,
    [userId],
  );
  if (!result.rowCount) throw new Error("The customer was not found or is suspended.");
}

function transactionFromInput(id: string, input: AdminExpenseInput, data: FinanceData): Transaction {
  return {
    id,
    description: input.title,
    category: input.category,
    date: input.date,
    amount: input.amount,
    type: "Expense",
    account: data.settings.defaultAccount,
  };
}

export async function createCustomerExpense({
  input,
  principal,
  request,
}: {
  input: AdminExpenseInput;
  principal: AdminPrincipal;
  request: Request;
}) {
  const client = await authDatabase.connect();
  const id = randomUUID();
  try {
    await client.query("BEGIN");
    await assertCustomerExists(client, input.userId);
    const data = await getFinanceDataForUpdate(client, input.userId);
    const categoryId = await findCategoryId(client, input.category);
    if (!categoryId) throw new Error("The selected expense category is not active.");
    const transaction = transactionFromInput(id, input, data);
    await client.query(
      `INSERT INTO morrow_finance.expenses
         (id, user_id, title, amount, currency, category_id, expense_date, notes, status, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8, $9, $10, $10)`,
      [id, input.userId, input.title, String(input.amount), data.settings.currency, categoryId, input.date, input.notes, input.status, principal.userId],
    );
    const updatedData = { ...data, transactions: [transaction, ...data.transactions] };
    await saveFinanceDataWithClient(client, input.userId, updatedData);
    await writeAdminAuditWithClient(client, {
      principal,
      request,
      action: "expense.created",
      resourceType: "expense",
      resourceId: id,
      afterValue: { userId: input.userId, title: input.title, amount: input.amount, category: input.category, date: input.date, notes: input.notes, status: input.status },
    });
    await client.query("COMMIT");
    return { id, userId: input.userId, title: input.title, amount: input.amount, category: input.category, date: input.date, notes: input.notes, status: input.status, currency: data.settings.currency };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function updateCustomerExpense({
  expenseId,
  input,
  principal,
  request,
}: {
  expenseId: string;
  input: Omit<AdminExpenseInput, "userId">;
  principal: AdminPrincipal;
  request: Request;
}) {
  const client = await authDatabase.connect();
  try {
    await client.query("BEGIN");
    const existing = await client.query<{
      user_id: string;
      title: string;
      amount: string;
      currency: string;
      category_id: string;
      expense_date: string;
      notes: string;
      status: AdminExpenseInput["status"];
    }>(
      `SELECT user_id, title, amount::text, currency, category_id,
              expense_date::text, notes, status
       FROM morrow_finance.expenses
       WHERE id = $1 AND deleted_at IS NULL
       FOR UPDATE`,
      [expenseId],
    );
    const before = existing.rows[0];
    if (!before) {
      await client.query("ROLLBACK");
      return null;
    }
    const data = await getFinanceDataForUpdate(client, before.user_id);
    const original = data.transactions.find((transaction) => transaction.id === expenseId);
    if (!original) throw new Error("The expense is missing from the customer's ledger.");
    const categoryId = await findCategoryId(client, input.category);
    if (!categoryId) throw new Error("The selected expense category is not active.");
    const updatedTransaction = transactionFromInput(expenseId, { ...input, userId: before.user_id }, data);
    const updatedData = {
      ...data,
      transactions: data.transactions.map((transaction) => transaction.id === expenseId ? updatedTransaction : transaction),
    };
    await client.query(
      `UPDATE morrow_finance.expenses
       SET title = $2, amount = $3, category_id = $4, expense_date = $5::date,
           notes = $6, status = $7, updated_by = $8, updated_at = now()
       WHERE id = $1`,
      [expenseId, input.title, String(input.amount), categoryId, input.date, input.notes, input.status, principal.userId],
    );
    await saveFinanceDataWithClient(client, before.user_id, updatedData);
    await writeAdminAuditWithClient(client, {
      principal,
      request,
      action: "expense.updated",
      resourceType: "expense",
      resourceId: expenseId,
      beforeValue: before,
      afterValue: input,
    });
    await client.query("COMMIT");
    return { id: expenseId, userId: before.user_id, title: input.title, amount: input.amount, category: input.category, date: input.date, notes: input.notes, status: input.status, currency: before.currency };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function softDeleteCustomerExpense({
  expenseId,
  principal,
  request,
}: {
  expenseId: string;
  principal: AdminPrincipal;
  request: Request;
}) {
  const client = await authDatabase.connect();
  try {
    await client.query("BEGIN");
    const existing = await client.query<{
      user_id: string;
      title: string;
      amount: string;
      currency: string;
      category_id: string;
      expense_date: string;
      notes: string;
      status: AdminExpenseInput["status"];
    }>(
      `SELECT user_id, title, amount::text, currency, category_id,
              expense_date::text, notes, status
       FROM morrow_finance.expenses
       WHERE id = $1 AND deleted_at IS NULL
       FOR UPDATE`,
      [expenseId],
    );
    const before = existing.rows[0];
    if (!before) {
      await client.query("ROLLBACK");
      return null;
    }
    const data = await getFinanceDataForUpdate(client, before.user_id);
    const updatedData = {
      ...data,
      transactions: data.transactions.filter((transaction) => transaction.id !== expenseId),
    };
    await client.query(
      "UPDATE morrow_finance.expenses SET deleted_at = now(), updated_by = $2, updated_at = now() WHERE id = $1",
      [expenseId, principal.userId],
    );
    await saveFinanceDataWithClient(client, before.user_id, updatedData);
    await writeAdminAuditWithClient(client, {
      principal,
      request,
      action: "expense.deleted",
      resourceType: "expense",
      resourceId: expenseId,
      beforeValue: before,
      afterValue: { deleted: true },
    });
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function restoreCustomerExpense({
  expenseId,
  principal,
  request,
}: {
  expenseId: string;
  principal: AdminPrincipal;
  request: Request;
}) {
  const client = await authDatabase.connect();
  try {
    await client.query("BEGIN");
    const existing = await client.query<{
      user_id: string;
      title: string;
      amount: string;
      currency: string;
      category_id: string;
      expense_date: string;
      status: AdminExpenseInput["status"];
      category: string;
    }>(
      `SELECT expense.user_id, expense.title, expense.amount::text, expense.currency,
              expense.category_id, expense.expense_date::text, expense.status, category.name AS category
       FROM morrow_finance.expenses AS expense
       JOIN morrow_finance.expense_categories AS category ON category.id = expense.category_id
       WHERE expense.id = $1 AND expense.deleted_at IS NOT NULL
       FOR UPDATE`,
      [expenseId],
    );
    const row = existing.rows[0];
    if (!row) {
      await client.query("ROLLBACK");
      return null;
    }
    const data = await getFinanceDataForUpdate(client, row.user_id);
    if (data.transactions.some((transaction) => transaction.id === expenseId)) {
      throw new Error("The expense is already present in the customer's ledger.");
    }
    const category = row.category;
    const transaction: Transaction = {
      id: expenseId,
      description: row.title,
      category,
      date: row.expense_date,
      amount: Number(row.amount),
      type: "Expense",
      account: data.settings.defaultAccount,
    };
    if (!Number.isFinite(transaction.amount)) throw new Error("The expense amount is invalid.");
    const updatedData = { ...data, transactions: [transaction, ...data.transactions] };
    await client.query(
      "UPDATE morrow_finance.expenses SET deleted_at = NULL, updated_by = $2, updated_at = now() WHERE id = $1",
      [expenseId, principal.userId],
    );
    await saveFinanceDataWithClient(client, row.user_id, updatedData);
    await writeAdminAuditWithClient(client, {
      principal,
      request,
      action: "expense.restored",
      resourceType: "expense",
      resourceId: expenseId,
      beforeValue: { deleted: true },
      afterValue: transaction,
    });
    await client.query("COMMIT");
    return { id: expenseId, userId: row.user_id, title: transaction.description, amount: transaction.amount, category: transaction.category, date: transaction.date, account: transaction.account, status: row.status };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function reviewCustomerExpense({
  expenseId,
  status,
  principal,
  request,
}: {
  expenseId: string;
  status: "approved" | "rejected" | "pending";
  principal: AdminPrincipal;
  request: Request;
}) {
  const client = await authDatabase.connect();
  try {
    await client.query("BEGIN");
    const existing = await client.query<{ status: string }>(
      `SELECT status FROM morrow_finance.expenses
       WHERE id = $1 AND deleted_at IS NULL
       FOR UPDATE`,
      [expenseId],
    );
    const before = existing.rows[0];
    if (!before) {
      await client.query("ROLLBACK");
      return false;
    }
    await client.query(
      "UPDATE morrow_finance.expenses SET status = $2, updated_by = $3, updated_at = now() WHERE id = $1",
      [expenseId, status, principal.userId],
    );
    await writeAdminAuditWithClient(client, {
      principal,
      request,
      action: "expense.reviewed",
      resourceType: "expense",
      resourceId: expenseId,
      beforeValue: before,
      afterValue: { status },
    });
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function listAdminExpenses({
  userId,
  status,
  includeDeleted,
  limit,
}: {
  userId?: string;
  status?: string;
  includeDeleted: boolean;
  limit: number;
}) {
  const result = await authDatabase.query(
    `SELECT expense.id, expense.user_id AS "userId", customer.name AS "customerName",
            customer.email AS "customerEmail", expense.title, expense.amount::text AS amount,
            expense.currency, expense.category_id AS "categoryId",
            category.name AS category, expense.expense_date::text AS date,
            expense.notes, expense.status, expense.deleted_at IS NOT NULL AS "deleted",
            expense.created_at::text AS "createdAt",
            COALESCE(image_counts.image_count, 0)::int AS "imageCount"
     FROM morrow_finance.expenses AS expense
     JOIN morrow_auth."user" AS customer ON customer.id = expense.user_id
     JOIN morrow_finance.expense_categories AS category ON category.id = expense.category_id
     LEFT JOIN (
       SELECT expense_id, count(*)::int AS image_count
       FROM morrow_finance.expense_images
       GROUP BY expense_id
     ) AS image_counts ON image_counts.expense_id = expense.id
     WHERE ($1::text IS NULL OR expense.user_id = $1)
       AND ($2::text IS NULL OR expense.status = $2)
       AND ($3::boolean OR expense.deleted_at IS NULL)
     ORDER BY expense.expense_date DESC, expense.created_at DESC
     LIMIT $4`,
    [userId ?? null, status ?? null, includeDeleted, limit],
  );
  return result.rows;
}

export async function listExpenseCustomers(limit = 200) {
  const result = await authDatabase.query(
    `SELECT customer.id, customer.name, customer.email,
            COALESCE(finance.data -> 'settings' ->> 'currency', 'NGN') AS currency
     FROM morrow_auth."user" AS customer
     LEFT JOIN morrow_finance.user_data AS finance ON finance.user_id = customer.id
     WHERE NOT EXISTS (
       SELECT 1 FROM morrow_admin.customer_suspensions AS suspension
       WHERE suspension.user_id = customer.id AND suspension.reactivated_at IS NULL
     )
     ORDER BY customer.created_at DESC
     LIMIT $1`,
    [limit],
  );
  return result.rows;
}

export async function addExpenseImages({
  expenseId,
  images,
  principal,
  request,
}: {
  expenseId: string;
  images: { originalName: string; contentType: string; bytes: Buffer; thumbnail: Buffer | null }[];
  principal: AdminPrincipal;
  request: Request;
}) {
  const client = await authDatabase.connect();
  try {
    await client.query("BEGIN");
    const expense = await client.query(
      `SELECT id FROM morrow_finance.expenses
       WHERE id = $1 AND deleted_at IS NULL
       FOR UPDATE`,
      [expenseId],
    );
    if (!expense.rowCount) {
      await client.query("ROLLBACK");
      return null;
    }
    const saved: { id: string; originalName: string; contentType: string; byteSize: number }[] = [];
    for (const image of images) {
      const result = await client.query<{ id: string }>(
        `INSERT INTO morrow_finance.expense_images
           (expense_id, original_name, content_type, byte_size, content,
            thumbnail_type, thumbnail, uploaded_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id`,
        [
          expenseId,
          image.originalName,
          image.contentType,
          image.bytes.byteLength,
          image.bytes,
          image.thumbnail ? "image/webp" : null,
          image.thumbnail,
          principal.userId,
        ],
      );
      saved.push({
        id: result.rows[0].id,
        originalName: image.originalName,
        contentType: image.contentType,
        byteSize: image.bytes.byteLength,
      });
    }
    await writeAdminAuditWithClient(client, {
      principal,
      request,
      action: "expense.images_uploaded",
      resourceType: "expense",
      resourceId: expenseId,
      afterValue: saved.map(({ originalName, contentType, byteSize }) => ({ originalName, contentType, byteSize })),
    });
    await client.query("COMMIT");
    return saved;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function getExpenseImage(imageId: string, thumbnail: boolean) {
  const result = await authDatabase.query<{ content_type: string; content: Buffer }>(
    `SELECT ${thumbnail ? "COALESCE(thumbnail_type, content_type)" : "content_type"} AS content_type,
            ${thumbnail ? "COALESCE(thumbnail, content)" : "content"} AS content
     FROM morrow_finance.expense_images
     WHERE id = $1`,
    [imageId],
  );
  return result.rows[0] ?? null;
}

export async function deleteExpenseImage({
  imageId,
  principal,
  request,
}: {
  imageId: string;
  principal: AdminPrincipal;
  request: Request;
}): Promise<boolean> {
  const client = await authDatabase.connect();
  try {
    await client.query("BEGIN");
    const image = await client.query<{ expense_id: string; original_name: string; content_type: string }>(
      `DELETE FROM morrow_finance.expense_images
       WHERE id = $1
       RETURNING expense_id, original_name, content_type`,
      [imageId],
    );
    const row = image.rows[0];
    if (!row) {
      await client.query("ROLLBACK");
      return false;
    }
    await writeAdminAuditWithClient(client, {
      principal,
      request,
      action: "expense.image_deleted",
      resourceType: "expense_image",
      resourceId: imageId,
      beforeValue: row,
    });
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
