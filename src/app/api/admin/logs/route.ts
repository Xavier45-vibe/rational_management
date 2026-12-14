import { authorizeAdmin } from "@/lib/admin";
import { authDatabase } from "@/lib/auth";

export async function GET(request: Request) {
  const access = await authorizeAdmin(request, "logs.read");
  if (access.response) return access.response;
  const result = await authDatabase.query(
    `SELECT event.id, event.event_type AS "eventType",
            event.page_path AS "pagePath", event.details,
            event.created_at::text AS "createdAt",
            session.browser, session.operating_system AS "operatingSystem",
            session.device_type AS "deviceType"
     FROM morrow_admin.activity_events AS event
     JOIN morrow_admin.activity_sessions AS session ON session.id = event.session_id
     WHERE event.event_type = 'error'
     ORDER BY event.created_at DESC
     LIMIT 200`,
  );
  return Response.json({ logs: result.rows });
}
