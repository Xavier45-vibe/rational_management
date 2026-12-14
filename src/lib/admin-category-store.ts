import "server-only";
import { randomUUID } from "node:crypto";
import { authDatabase } from "@/lib/auth";
import type { AdminPrincipal } from "@/lib/admin";
import { writeAdminAuditWithClient } from "@/lib/admin-store";

export async function listExpenseCategories(includeInactive = false) {
  const result = await authDatabase.query(
    `SELECT id, name, icon, is_active AS "isActive", created_at::text AS "createdAt"
     FROM morrow_finance.expense_categories
     WHERE $1::boolean OR is_active
     ORDER BY name`,
    [includeInactive],
  );
  return result.rows;
}

export async function createExpenseCategory({
  name,
  icon,
  principal,
  request,
}: {
  name: string;
  icon: string;
  principal: AdminPrincipal;
  request: Request;
}) {
  const baseId = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  const id = baseId || `category-${randomUUID()}`;
  const client = await authDatabase.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query<{ id: string }>(
      `INSERT INTO morrow_finance.expense_categories (id, name, icon, created_by)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [id, name.trim(), icon, principal.userId],
    );
    await writeAdminAuditWithClient(client, {
      principal,
      request,
      action: "expense_category.created",
      resourceType: "expense_category",
      resourceId: result.rows[0].id,
      afterValue: { name: name.trim(), icon },
    });
    await client.query("COMMIT");
    return result.rows[0].id;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function updateExpenseCategory({
  categoryId,
  name,
  icon,
  isActive,
  principal,
  request,
}: {
  categoryId: string;
  name: string;
  icon: string;
  isActive: boolean;
  principal: AdminPrincipal;
  request: Request;
}): Promise<boolean> {
  const client = await authDatabase.connect();
  try {
    await client.query("BEGIN");
    const existing = await client.query<{ name: string; icon: string; is_active: boolean }>(
      `SELECT name, icon, is_active
       FROM morrow_finance.expense_categories
       WHERE id = $1 FOR UPDATE`,
      [categoryId],
    );
    const before = existing.rows[0];
    if (!before) {
      await client.query("ROLLBACK");
      return false;
    }
    await client.query(
      `UPDATE morrow_finance.expense_categories
       SET name = $2, icon = $3, is_active = $4, updated_at = now()
       WHERE id = $1`,
      [categoryId, name.trim(), icon, isActive],
    );
    if (before.name !== name.trim()) {
      await client.query(
        `UPDATE morrow_finance.user_data AS finance
         SET data = jsonb_set(
           finance.data,
           '{transactions}',
           COALESCE((
             SELECT jsonb_agg(
               CASE WHEN transaction.value ->> 'category' = $2
                 THEN jsonb_set(transaction.value, '{category}', to_jsonb($3::text))
                 ELSE transaction.value
               END
             )
             FROM jsonb_array_elements(
               CASE WHEN jsonb_typeof(finance.data -> 'transactions') = 'array'
                 THEN finance.data -> 'transactions' ELSE '[]'::jsonb END
             ) AS transaction(value)
           ), '[]'::jsonb),
           true
         ),
         updated_at = now()
         WHERE EXISTS (
           SELECT 1
           FROM jsonb_array_elements(
             CASE WHEN jsonb_typeof(finance.data -> 'transactions') = 'array'
               THEN finance.data -> 'transactions' ELSE '[]'::jsonb END
           ) AS transaction(value)
           WHERE transaction.value ->> 'category' = $2
         )`,
        [categoryId, before.name, name.trim()],
      );
    }
    await writeAdminAuditWithClient(client, {
      principal,
      request,
      action: "expense_category.updated",
      resourceType: "expense_category",
      resourceId: categoryId,
      beforeValue: before,
      afterValue: { name: name.trim(), icon, isActive },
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

export async function deactivateExpenseCategory({
  categoryId,
  principal,
  request,
}: {
  categoryId: string;
  principal: AdminPrincipal;
  request: Request;
}): Promise<boolean> {
  const client = await authDatabase.connect();
  try {
    await client.query("BEGIN");
    const existing = await client.query<{ name: string; icon: string; is_active: boolean }>(
      `SELECT name, icon, is_active FROM morrow_finance.expense_categories
       WHERE id = $1 FOR UPDATE`,
      [categoryId],
    );
    const before = existing.rows[0];
    if (!before) {
      await client.query("ROLLBACK");
      return false;
    }
    await client.query(
      "UPDATE morrow_finance.expense_categories SET is_active = false, updated_at = now() WHERE id = $1",
      [categoryId],
    );
    await writeAdminAuditWithClient(client, {
      principal,
      request,
      action: "expense_category.deactivated",
      resourceType: "expense_category",
      resourceId: categoryId,
      beforeValue: before,
      afterValue: { ...before, is_active: false },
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
