import "server-only";
import { authDatabase } from "@/lib/auth";
import type { AdminPrincipal } from "@/lib/admin";
import { writeAdminAuditWithClient } from "@/lib/admin-store";

export async function createCustomerFeedback({
  userId,
  sessionId,
  rating,
  category,
  message,
  screenshot,
}: {
  userId: string;
  sessionId: string | null;
  rating: number;
  category: string;
  message: string;
  screenshot: { contentType: string; bytes: Buffer } | null;
}): Promise<string> {
  const client = await authDatabase.connect();
  try {
    await client.query("BEGIN");
    if (sessionId) {
      const session = await client.query(
        `SELECT 1 FROM morrow_admin.activity_sessions
         WHERE id = $1 AND user_id = $2
         LIMIT 1`,
        [sessionId, userId],
      );
      if (!session.rowCount) throw new Error("The feedback session does not belong to this account.");
    }
    const feedback = await client.query<{ id: string }>(
      `INSERT INTO morrow_admin.feedback (user_id, session_id, rating, category, message)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id`,
      [userId, sessionId, rating, category, message.trim()],
    );
    const feedbackId = feedback.rows[0].id;
    if (screenshot) {
      await client.query(
        `INSERT INTO morrow_admin.feedback_screenshots
           (feedback_id, content_type, byte_size, content)
         VALUES ($1, $2, $3, $4)`,
        [feedbackId, screenshot.contentType, screenshot.bytes.byteLength, screenshot.bytes],
      );
    }
    await client.query("COMMIT");
    return feedbackId;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function listAdminFeedback({ fullIdentity, limit }: { fullIdentity: boolean; limit: number }) {
  const result = await authDatabase.query(
    `SELECT feedback.id, feedback.rating, feedback.category, feedback.message, feedback.status,
            feedback.created_at::text AS "createdAt",
            feedback.session_id AS "sessionId",
            customer.name AS "customerName",
            CASE WHEN $1::boolean THEN customer.email
                 ELSE regexp_replace(customer.email, '^([^@])[^@]*(@.*)$', '\\1***\\2')
            END AS "customerEmail",
            EXISTS (
              SELECT 1 FROM morrow_admin.feedback_screenshots AS screenshot
              WHERE screenshot.feedback_id = feedback.id
            ) AS "hasScreenshot",
            COALESCE((
              SELECT jsonb_agg(jsonb_build_object(
                'id', reply.id, 'message', reply.message,
                'createdAt', reply.created_at, 'authorName', author.name
              ) ORDER BY reply.created_at)
              FROM morrow_admin.feedback_replies AS reply
              JOIN morrow_auth."user" AS author ON author.id = reply.author_user_id
              WHERE reply.feedback_id = feedback.id
            ), '[]'::jsonb) AS replies
     FROM morrow_admin.feedback AS feedback
     JOIN morrow_auth."user" AS customer ON customer.id = feedback.user_id
     ORDER BY feedback.created_at DESC
     LIMIT $2`,
    [fullIdentity, limit],
  );
  return result.rows;
}

export async function updateAdminFeedback({
  feedbackId,
  action,
  message,
  principal,
  request,
}: {
  feedbackId: string;
  action: "reply" | "resolve";
  message: string;
  principal: AdminPrincipal;
  request: Request;
}): Promise<boolean> {
  const client = await authDatabase.connect();
  try {
    await client.query("BEGIN");
    const existing = await client.query<{ status: string }>(
      `SELECT status FROM morrow_admin.feedback WHERE id = $1 FOR UPDATE`,
      [feedbackId],
    );
    const before = existing.rows[0];
    if (!before) {
      await client.query("ROLLBACK");
      return false;
    }
    if (action === "reply") {
      await client.query(
        `INSERT INTO morrow_admin.feedback_replies (feedback_id, author_user_id, message)
         VALUES ($1, $2, $3)`,
        [feedbackId, principal.userId, message.trim()],
      );
      const newStatus = before.status === "resolved" ? "resolved" : "replied";
      await client.query(
        `UPDATE morrow_admin.feedback
         SET status = $2, updated_at = now()
         WHERE id = $1`,
        [feedbackId, newStatus],
      );
      await writeAdminAuditWithClient(client, {
        principal,
        request,
        action: "feedback.replied",
        resourceType: "feedback",
        resourceId: feedbackId,
        beforeValue: before,
        afterValue: { status: newStatus, message },
      });
    } else {
      await client.query(
        "UPDATE morrow_admin.feedback SET status = 'resolved', updated_at = now() WHERE id = $1",
        [feedbackId],
      );
      await writeAdminAuditWithClient(client, {
        principal,
        request,
        action: "feedback.resolved",
        resourceType: "feedback",
        resourceId: feedbackId,
        beforeValue: before,
        afterValue: { status: "resolved" },
      });
    }
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function getFeedbackScreenshot(feedbackId: string) {
  const result = await authDatabase.query<{ content_type: string; content: Buffer }>(
    `SELECT content_type, content
     FROM morrow_admin.feedback_screenshots
     WHERE feedback_id = $1
     LIMIT 1`,
    [feedbackId],
  );
  return result.rows[0] ?? null;
}
