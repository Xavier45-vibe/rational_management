import "server-only";
import { createHmac } from "node:crypto";
import { authDatabase } from "@/lib/auth";
import { notifyAdminPermission, purgeExpiredActivity } from "@/lib/admin-store";

const consentVersion = "activity-v1";

export async function getActivityConsent(userId: string): Promise<{ granted: boolean; chosen: boolean }> {
  const result = await authDatabase.query<{ granted_at: string | null; policy_version: string }>(
    `SELECT granted_at::text AS granted_at, policy_version
     FROM morrow_admin.activity_consents
     WHERE user_id = $1`,
    [userId],
  );
  const row = result.rows[0];
  return { granted: Boolean(row?.granted_at), chosen: Boolean(row?.policy_version) };
}

export async function setActivityConsent(userId: string, granted: boolean) {
  await authDatabase.query(
    `INSERT INTO morrow_admin.activity_consents
       (user_id, policy_version, granted_at, revoked_at, updated_at)
     VALUES ($1, $2, CASE WHEN $3 THEN now() ELSE NULL END,
             CASE WHEN $3 THEN NULL ELSE now() END, now())
     ON CONFLICT (user_id) DO UPDATE
     SET policy_version = EXCLUDED.policy_version,
         granted_at = CASE WHEN $3 THEN now() ELSE morrow_admin.activity_consents.granted_at END,
         revoked_at = CASE WHEN $3 THEN NULL ELSE now() END,
         updated_at = now()`,
    [userId, consentVersion, granted],
  );
  if (!granted) {
    await authDatabase.query(
      `UPDATE morrow_admin.activity_sessions
       SET ended_at = COALESCE(ended_at, now()), end_reason = 'consent_revoked'
       WHERE user_id = $1 AND ended_at IS NULL`,
      [userId],
    );
  }
  return { granted, policyVersion: consentVersion };
}

function hashIp(request: Request): string | null {
  const ip = request.headers.get("x-real-ip")?.trim()
    || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const secret = process.env.BETTER_AUTH_SECRET;
  return ip && secret ? createHmac("sha256", secret).update(ip).digest("hex") : null;
}

function getDeviceInfo(userAgent: string) {
  const browser = /Edg\//.test(userAgent) ? "Edge"
    : /Firefox\//.test(userAgent) ? "Firefox"
      : /Chrome\//.test(userAgent) ? "Chrome"
        : /Safari\//.test(userAgent) ? "Safari"
          : "Other";
  const operatingSystem = /Windows/.test(userAgent) ? "Windows"
    : /Android/.test(userAgent) ? "Android"
      : /iPhone|iPad|iOS/.test(userAgent) ? "iOS"
        : /Mac OS/.test(userAgent) ? "macOS"
          : /Linux/.test(userAgent) ? "Linux"
            : "Other";
  const deviceType = /iPad|Tablet/.test(userAgent) ? "tablet"
    : /Mobile|Android|iPhone/.test(userAgent) ? "mobile"
      : "desktop";
  return { browser, operatingSystem, deviceType };
}

async function ensureConsent(userId: string): Promise<boolean> {
  const consent = await authDatabase.query(
    `SELECT 1 FROM morrow_admin.activity_consents
     WHERE user_id = $1 AND granted_at IS NOT NULL AND revoked_at IS NULL
     LIMIT 1`,
    [userId],
  );
  return consent.rowCount === 1;
}

export async function startActivitySession({
  userId,
  request,
  referrer,
}: {
  userId: string;
  request: Request;
  referrer: string | null;
}): Promise<string> {
  if (!(await ensureConsent(userId))) throw new Error("Activity tracking consent is required.");
  const client = await authDatabase.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `UPDATE morrow_admin.activity_sessions
       SET ended_at = now(),
           end_reason = CASE
             WHEN last_seen_at < now() - interval '30 minutes' THEN 'inactivity'
             ELSE 'replaced'
           END
       WHERE user_id = $1 AND ended_at IS NULL`,
      [userId],
    );
    const userAgent = request.headers.get("user-agent")?.slice(0, 512) ?? "";
    const device = getDeviceInfo(userAgent);
    const country = request.headers.get("x-vercel-ip-country")?.toUpperCase();
    const result = await client.query<{ id: string }>(
      `INSERT INTO morrow_admin.activity_sessions
         (user_id, referrer, device_type, browser, operating_system, country_code,
          ip_hash, user_agent, consent_version)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id`,
      [
        userId,
        referrer,
        device.deviceType,
        device.browser,
        device.operatingSystem,
        country && /^[A-Z]{2}$/.test(country) ? country : null,
        hashIp(request),
        userAgent || null,
        consentVersion,
      ],
    );
    await client.query("COMMIT");
    const sessionId = result.rows[0].id;
    try {
      await notifyAdminPermission("activity.read", "customer.session_started", { sessionId });
      await notifyAdminPermission("activity.technical", "technical.session_started", { sessionId });
    } catch (error) {
      console.error("Activity session started but admin notifications failed:", error);
    }
    return sessionId;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function resumeActivitySession({
  userId,
  sessionId,
  request,
  referrer,
}: {
  userId: string;
  sessionId: string;
  request: Request;
  referrer: string | null;
}): Promise<{ sessionId: string; resumed: boolean }> {
  if (!(await ensureConsent(userId))) throw new Error("Activity tracking consent is required.");
  const result = await authDatabase.query(
    `UPDATE morrow_admin.activity_sessions
     SET last_seen_at = now()
     WHERE id = $1 AND user_id = $2 AND ended_at IS NULL
       AND last_seen_at >= now() - interval '30 minutes'
     RETURNING id`,
    [sessionId, userId],
  );
  if (result.rowCount) return { sessionId, resumed: true };
  return {
    sessionId: await startActivitySession({ userId, request, referrer }),
    resumed: false,
  };
}

export async function heartbeatActivitySession(userId: string, sessionId: string): Promise<boolean> {
  if (!(await ensureConsent(userId))) return false;
  const result = await authDatabase.query(
    `UPDATE morrow_admin.activity_sessions
     SET last_seen_at = now()
     WHERE id = $1 AND user_id = $2 AND ended_at IS NULL
       AND last_seen_at >= now() - interval '30 minutes'
     RETURNING id`,
    [sessionId, userId],
  );
  return result.rowCount === 1;
}

export async function endActivitySession(
  userId: string,
  sessionId: string,
  reason: "logout" | "tab_close" | "inactivity",
): Promise<boolean> {
  const result = await authDatabase.query(
    `UPDATE morrow_admin.activity_sessions
     SET ended_at = COALESCE(ended_at, now()), end_reason = COALESCE(end_reason, $3)
     WHERE id = $1 AND user_id = $2
     RETURNING id`,
    [sessionId, userId, reason],
  );
  if (result.rowCount) {
    try {
      await notifyAdminPermission("activity.read", "customer.session_ended", { sessionId, reason });
      await notifyAdminPermission("activity.technical", "technical.session_ended", { sessionId, reason });
    } catch (error) {
      console.error("Activity session ended but admin notifications failed:", error);
    }
  }
  return result.rowCount === 1;
}

export async function recordActivityEvent({
  userId,
  sessionId,
  eventType,
  pagePath,
  details,
}: {
  userId: string;
  sessionId: string;
  eventType: string;
  pagePath: string;
  details: Record<string, string | number | boolean>;
}): Promise<void> {
  if (!(await ensureConsent(userId))) throw new Error("Activity tracking consent is required.");
  const session = await authDatabase.query(
    `SELECT 1 FROM morrow_admin.activity_sessions
     WHERE id = $1 AND user_id = $2 AND ended_at IS NULL
     LIMIT 1`,
    [sessionId, userId],
  );
  if (!session.rowCount) throw new Error("The activity session was not found or has ended.");
  await authDatabase.query(
    `INSERT INTO morrow_admin.activity_events
       (session_id, user_id, event_type, page_path, details)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [sessionId, userId, eventType, pagePath, JSON.stringify(details)],
  );
}

export async function listAdminActivity({
  sessionId,
  canReadTimeline,
  canReadTechnical,
  canSeeFullIdentity,
}: {
  sessionId?: string;
  canReadTimeline: boolean;
  canReadTechnical: boolean;
  canSeeFullIdentity: boolean;
}) {
  await purgeExpiredActivity();
  const sessions = await authDatabase.query(
    `SELECT activity.id, activity.user_id AS "userId",
            CASE WHEN $1::boolean THEN customer.name ELSE 'Customer' END AS "customerName",
            CASE WHEN $2::boolean THEN customer.email
                 WHEN $3::boolean THEN NULL
                 ELSE regexp_replace(customer.email, '^([^@])[^@]*(@.*)$', '\\1***\\2')
            END AS "customerEmail",
            activity.started_at::text AS "startedAt",
            activity.last_seen_at::text AS "lastSeenAt",
            activity.ended_at::text AS "endedAt",
            activity.end_reason AS "endReason",
            activity.referrer,
            activity.device_type AS "deviceType",
            activity.browser,
            activity.operating_system AS "operatingSystem",
            activity.country_code AS "countryCode",
            CASE WHEN $3::boolean THEN activity.ip_hash ELSE NULL END AS "ipHash",
            CASE WHEN $3::boolean THEN activity.user_agent ELSE NULL END AS "userAgent"
     FROM morrow_admin.activity_sessions AS activity
     JOIN morrow_auth."user" AS customer ON customer.id = activity.user_id
     WHERE ($4::uuid IS NULL OR activity.id = $4::uuid)
     ORDER BY activity.started_at DESC
     LIMIT 100`,
    [canReadTimeline, canSeeFullIdentity, canReadTechnical, sessionId ?? null],
  );
  const ids = sessions.rows.map((session) => session.id as string);
  if (!ids.length) return { sessions: [], events: [] };
  const events = await authDatabase.query(
    `SELECT id, session_id AS "sessionId", event_type AS "eventType",
            page_path AS "pagePath", details, created_at::text AS "createdAt"
     FROM morrow_admin.activity_events
     WHERE session_id = ANY($1::uuid[])
     ORDER BY created_at DESC
     LIMIT 500`,
    [ids],
  );
  return { sessions: sessions.rows, events: events.rows };
}
