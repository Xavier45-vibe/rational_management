import "server-only";
import { authDatabase } from "@/lib/auth";
import { isFinanceData, type FinanceData } from "@/lib/finance";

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

export async function saveFinanceData(userId: string, data: FinanceData): Promise<void> {
  if (!isFinanceData(data)) {
    throw new Error("Finance data failed validation.");
  }
  await authDatabase.query(
    `INSERT INTO morrow_finance.user_data (user_id, data, updated_at)
     VALUES ($1, $2::jsonb, now())
     ON CONFLICT (user_id)
     DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
    [userId, JSON.stringify(data)],
  );
}
