import "server-only";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { authDatabase } from "@/lib/auth";
import type { AdminPrincipal } from "@/lib/admin";

export type AdminRoleRecord = {
  id: string;
  name: string;
  description: string;
  isSystem: boolean;
  permissions: string[];
  memberCount: number;
};

function hashAddress(request: Request): string | null {
  const address = request.headers.get("x-real-ip")?.trim()
    || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!address || !secret) return null;
  return createHmac("sha256", secret).update(address).digest("hex");
}

function getSecret(): string {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("BETTER_AUTH_SECRET must be configured for admin governance.");
  return secret;
}

function hashLoginKey(email: string, request: Request): string {
  const address = request.headers.get("x-real-ip")?.trim()
    || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || "unknown";
  return createHmac("sha256", getSecret())
    .update(`${email.trim().toLowerCase()}|${address}`)
    .digest("hex");
}

export async function writeAdminAudit({
  principal,
  request,
  action,
  resourceType,
  resourceId = null,
  outcome = "success",
  beforeValue = null,
  afterValue = null,
}: {
  principal: AdminPrincipal;
  request: Request;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  outcome?: "success" | "denied" | "failure";
  beforeValue?: unknown;
  afterValue?: unknown;
}): Promise<void> {
  await authDatabase.query(
    `INSERT INTO morrow_admin.audit_logs
       (actor_user_id, actor_email, action, resource_type, resource_id, outcome,
        before_value, after_value, ip_hash, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10)`,
    [
      principal.userId,
      principal.email,
      action,
      resourceType,
      resourceId,
      outcome,
      beforeValue === null ? null : JSON.stringify(beforeValue),
      afterValue === null ? null : JSON.stringify(afterValue),
      hashAddress(request),
      request.headers.get("user-agent")?.slice(0, 512) ?? null,
    ],
  );
}

export async function writeAdminAuditWithClient(
  client: PoolClient,
  input: {
    principal: AdminPrincipal;
    request: Request;
    action: string;
    resourceType: string;
    resourceId?: string | null;
    outcome?: "success" | "denied" | "failure";
    beforeValue?: unknown;
    afterValue?: unknown;
  },
): Promise<void> {
  const { principal, request, action, resourceType, resourceId = null, outcome = "success", beforeValue = null, afterValue = null } = input;
  await client.query(
    `INSERT INTO morrow_admin.audit_logs
       (actor_user_id, actor_email, action, resource_type, resource_id, outcome,
        before_value, after_value, ip_hash, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10)`,
    [
      principal.userId,
      principal.email,
      action,
      resourceType,
      resourceId,
      outcome,
      beforeValue === null ? null : JSON.stringify(beforeValue),
      afterValue === null ? null : JSON.stringify(afterValue),
      hashAddress(request),
      request.headers.get("user-agent")?.slice(0, 512) ?? null,
    ],
  );
}

export async function notifyAdminPermission(
  permissionId: string,
  eventType: string,
  payload: Record<string, string>,
): Promise<void> {
  await authDatabase.query(
    `INSERT INTO morrow_admin.notifications (recipient_user_id, event_type, payload)
     SELECT DISTINCT membership.user_id, $2, $3::jsonb
     FROM morrow_admin.admin_memberships AS membership
     JOIN morrow_admin.admin_user_roles AS user_role ON user_role.user_id = membership.user_id
     JOIN morrow_admin.role_permissions AS role_permission ON role_permission.role_id = user_role.role_id
     WHERE membership.status = 'active'
       AND role_permission.permission_id = $1`,
    [permissionId, eventType, JSON.stringify(payload)],
  );
}

export async function listAdminRoles(): Promise<AdminRoleRecord[]> {
  const result = await authDatabase.query<{
    id: string;
    name: string;
    description: string;
    is_system: boolean;
    permissions: string[];
    member_count: string;
  }>(
    `SELECT role.id, role.name, role.description, role.is_system,
            COALESCE(array_agg(DISTINCT role_permission.permission_id)
              FILTER (WHERE role_permission.permission_id IS NOT NULL), ARRAY[]::text[]) AS permissions,
            count(DISTINCT user_role.user_id)::text AS member_count
     FROM morrow_admin.roles AS role
     LEFT JOIN morrow_admin.role_permissions AS role_permission ON role_permission.role_id = role.id
     LEFT JOIN morrow_admin.admin_user_roles AS user_role ON user_role.role_id = role.id
     GROUP BY role.id, role.name, role.description, role.is_system
     ORDER BY role.is_system DESC, role.name`,
  );
  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    isSystem: row.is_system,
    permissions: row.permissions,
    memberCount: Number(row.member_count),
  }));
}

export async function createCustomAdminRole({
  principal,
  request,
  name,
  description,
  permissions,
}: {
  principal: AdminPrincipal;
  request: Request;
  name: string;
  description: string;
  permissions: string[];
}): Promise<AdminRoleRecord> {
  const id = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  if (!id || id.length > 48 || ["super_admin", "admin", "customer_care", "tech", "finance", "content_manager", "auditor"].includes(id)) {
    throw new Error("Choose a different custom role name.");
  }
  const client = await authDatabase.connect();
  try {
    await client.query("BEGIN");
    const inserted = await client.query(
      `INSERT INTO morrow_admin.roles (id, name, description, is_system, created_by)
       VALUES ($1, $2, $3, false, $4)
       RETURNING id`,
      [id, name.trim(), description.trim(), principal.userId],
    );
    await client.query(
      `INSERT INTO morrow_admin.role_permissions (role_id, permission_id)
       SELECT $1, permissions.permission_id
       FROM unnest($2::text[]) AS permissions(permission_id)`,
      [id, permissions],
    );
    await writeAdminAuditWithClient(client, {
      principal,
      request,
      action: "role.created",
      resourceType: "role",
      resourceId: inserted.rows[0].id,
      afterValue: { name: name.trim(), description: description.trim(), permissions },
    });
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  const roles = await listAdminRoles();
  const role = roles.find((candidate) => candidate.id === id);
  if (!role) throw new Error("The new role could not be loaded.");
  return role;
}

export async function updateCustomAdminRole({
  principal,
  request,
  roleId,
  name,
  description,
  permissions,
}: {
  principal: AdminPrincipal;
  request: Request;
  roleId: string;
  name: string;
  description: string;
  permissions: string[];
}): Promise<AdminRoleRecord | null> {
  const client = await authDatabase.connect();
  try {
    await client.query("BEGIN");
    const existing = await client.query<{ name: string; description: string; is_system: boolean }>(
      "SELECT name, description, is_system FROM morrow_admin.roles WHERE id = $1 FOR UPDATE",
      [roleId],
    );
    const existingRole = existing.rows[0];
    if (!existingRole) {
      await client.query("ROLLBACK");
      return null;
    }
    if (existingRole.is_system) {
      throw new Error("Built-in roles cannot be edited. Create a custom role instead.");
    }
    const existingPermissions = await client.query<{ permission_id: string }>(
      "SELECT permission_id FROM morrow_admin.role_permissions WHERE role_id = $1",
      [roleId],
    );
    const before = {
      ...existingRole,
      permissions: existingPermissions.rows.map((row) => row.permission_id),
    };
    await client.query(
      "UPDATE morrow_admin.roles SET name = $2, description = $3, updated_at = now() WHERE id = $1",
      [roleId, name.trim(), description.trim()],
    );
    await client.query("DELETE FROM morrow_admin.role_permissions WHERE role_id = $1", [roleId]);
    await client.query(
      `INSERT INTO morrow_admin.role_permissions (role_id, permission_id)
       SELECT $1, permissions.permission_id
       FROM unnest($2::text[]) AS permissions(permission_id)`,
      [roleId, permissions],
    );
    await writeAdminAuditWithClient(client, {
      principal,
      request,
      action: "role.updated",
      resourceType: "role",
      resourceId: roleId,
      beforeValue: before,
      afterValue: { name: name.trim(), description: description.trim(), permissions },
    });
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  const roles = await listAdminRoles();
  return roles.find((candidate) => candidate.id === roleId) ?? null;
}

export async function deleteCustomAdminRole({
  principal,
  request,
  roleId,
}: {
  principal: AdminPrincipal;
  request: Request;
  roleId: string;
}): Promise<boolean> {
  const client = await authDatabase.connect();
  try {
    await client.query("BEGIN");
    const role = await client.query<{ name: string; is_system: boolean }>(
      "SELECT name, is_system FROM morrow_admin.roles WHERE id = $1 FOR UPDATE",
      [roleId],
    );
    const existing = role.rows[0];
    if (!existing) {
      await client.query("ROLLBACK");
      return false;
    }
    if (existing.is_system) {
      throw new Error("Built-in roles cannot be deleted.");
    }
    const assigned = await client.query(
      "SELECT 1 FROM morrow_admin.admin_user_roles WHERE role_id = $1 LIMIT 1",
      [roleId],
    );
    if (assigned.rowCount) {
      throw new Error("Remove this role from administrators before deleting it.");
    }
    await client.query("DELETE FROM morrow_admin.roles WHERE id = $1", [roleId]);
    await writeAdminAuditWithClient(client, {
      principal,
      request,
      action: "role.deleted",
      resourceType: "role",
      resourceId: roleId,
      beforeValue: existing,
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

export async function createAdminInvitation({
  email,
  displayName,
  roleId,
  principal,
  request,
}: {
  email: string;
  displayName: string;
  roleId: string;
  principal: AdminPrincipal;
  request: Request;
}): Promise<{ id: string; token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHmac("sha256", getSecret())
    .update(token)
    .digest("hex");
  const id = randomUUID();
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const client = await authDatabase.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO morrow_admin.admin_invitations
         (id, email, display_name, role_id, token_hash, created_by, expires_at)
       VALUES ($1, lower($2), $3, $4, $5, $6, $7)`,
      [id, email, displayName, roleId, tokenHash, principal.userId, expiresAt],
    );
    await writeAdminAuditWithClient(client, {
      principal,
      request,
      action: "admin.invitation.created",
      resourceType: "admin_invitation",
      resourceId: id,
      afterValue: { email: email.toLowerCase(), displayName, roleId, expiresAt },
    });
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  return { id, token, expiresAt };
}

export async function listAdminOperators() {
  const result = await authDatabase.query<{
    user_id: string;
    name: string;
    email: string;
    status: string;
    two_factor_enabled: boolean;
    roles: string[];
  }>(
    `SELECT auth_user.id AS user_id, auth_user.name, auth_user.email,
            membership.status, auth_user."twoFactorEnabled" AS two_factor_enabled,
            COALESCE(array_agg(DISTINCT role.name) FILTER (WHERE role.name IS NOT NULL), ARRAY[]::text[]) AS roles
     FROM morrow_admin.admin_memberships AS membership
     JOIN morrow_auth."user" AS auth_user ON auth_user.id = membership.user_id
     LEFT JOIN morrow_admin.admin_user_roles AS user_role ON user_role.user_id = membership.user_id
     LEFT JOIN morrow_admin.roles AS role ON role.id = user_role.role_id
     GROUP BY auth_user.id, auth_user.name, auth_user.email, membership.status, auth_user."twoFactorEnabled"
     ORDER BY auth_user.name`,
  );
  return result.rows;
}

export async function listPendingAdminInvitations() {
  const result = await authDatabase.query<{
    id: string;
    email: string;
    display_name: string;
    role_name: string;
    created_at: string;
    expires_at: string;
  }>(
    `SELECT invitation.id, invitation.email, invitation.display_name, role.name AS role_name,
            invitation.created_at::text AS created_at, invitation.expires_at::text AS expires_at
     FROM morrow_admin.admin_invitations AS invitation
     JOIN morrow_admin.roles AS role ON role.id = invitation.role_id
     WHERE invitation.accepted_at IS NULL
       AND invitation.revoked_at IS NULL
       AND invitation.expires_at > now()
     ORDER BY invitation.created_at DESC`,
  );
  return result.rows;
}

export async function hasPendingAdminInvitation(email: string): Promise<boolean> {
  const result = await authDatabase.query(
    `SELECT 1 FROM morrow_admin.admin_invitations
     WHERE lower(email) = lower($1)
       AND accepted_at IS NULL
       AND revoked_at IS NULL
       AND expires_at > now()
     LIMIT 1`,
    [email.trim()],
  );
  return result.rowCount === 1;
}

export async function updateAdminOperator({
  principal,
  request,
  userId,
  roles,
  status,
}: {
  principal: AdminPrincipal;
  request: Request;
  userId: string;
  roles: string[];
  status: "active" | "suspended" | "revoked";
}): Promise<boolean> {
  const client = await authDatabase.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["morrow-super-admin-guard"]);
    const membership = await client.query<{ status: string }>(
      "SELECT status FROM morrow_admin.admin_memberships WHERE user_id = $1 FOR UPDATE",
      [userId],
    );
    if (!membership.rows[0]) {
      await client.query("ROLLBACK");
      return false;
    }
    const currentRoles = await client.query<{ role_id: string }>(
      "SELECT role_id FROM morrow_admin.admin_user_roles WHERE user_id = $1 FOR UPDATE",
      [userId],
    );
    const existingRoleIds = currentRoles.rows.map((row) => row.role_id);
    const wouldRemoveSuperAdmin = existingRoleIds.includes("super_admin")
      && (status !== "active" || !roles.includes("super_admin"));
    if (wouldRemoveSuperAdmin && userId !== principal.userId) {
      throw new Error("A Super Admin cannot be suspended or demoted by another administrator.");
    }
    if (wouldRemoveSuperAdmin) {
      const activeSuperAdmins = await client.query<{ count: string }>(
        `SELECT count(DISTINCT user_role.user_id)::text AS count
         FROM morrow_admin.admin_user_roles AS user_role
         JOIN morrow_admin.admin_memberships AS membership ON membership.user_id = user_role.user_id
         WHERE user_role.role_id = 'super_admin'
           AND membership.status = 'active'`,
      );
      if (Number(activeSuperAdmins.rows[0]?.count ?? 0) <= 1) {
        throw new Error("At least one active Super Admin must remain.");
      }
    }
    const validRoles = await client.query<{ id: string }>(
      "SELECT id FROM morrow_admin.roles WHERE id = ANY($1::text[])",
      [roles],
    );
    if (validRoles.rowCount !== new Set(roles).size) {
      throw new Error("One or more selected roles do not exist.");
    }
    await client.query(
      "UPDATE morrow_admin.admin_memberships SET status = $2, updated_at = now() WHERE user_id = $1",
      [userId, status],
    );
    await client.query("DELETE FROM morrow_admin.admin_user_roles WHERE user_id = $1", [userId]);
    if (roles.length > 0) {
      await client.query(
        `INSERT INTO morrow_admin.admin_user_roles (user_id, role_id, assigned_by)
         SELECT $1, selected.role_id, $2
         FROM unnest($3::text[]) AS selected(role_id)`,
        [userId, principal.userId, roles],
      );
    }
    await writeAdminAuditWithClient(client, {
      principal,
      request,
      action: "admin.operator.updated",
      resourceType: "admin_operator",
      resourceId: userId,
      beforeValue: { status: membership.rows[0].status, roles: existingRoleIds },
      afterValue: { status, roles },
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

export async function isAdminLoginBlocked(email: string, request: Request): Promise<boolean> {
  const result = await authDatabase.query<{ blocked: boolean }>(
    `SELECT COALESCE(blocked_until > now(), false) AS blocked
     FROM morrow_admin.admin_login_attempts
     WHERE subject_hash = $1`,
    [hashLoginKey(email, request)],
  );
  return result.rows[0]?.blocked ?? false;
}

export async function recordAdminLoginFailure(email: string, request: Request): Promise<void> {
  await authDatabase.query(
    `INSERT INTO morrow_admin.admin_login_attempts
       (subject_hash, window_started_at, failure_count, blocked_until, updated_at)
     VALUES ($1, now(), 1, NULL, now())
     ON CONFLICT (subject_hash) DO UPDATE
     SET window_started_at = CASE
           WHEN morrow_admin.admin_login_attempts.window_started_at < now() - interval '15 minutes'
             THEN now()
           ELSE morrow_admin.admin_login_attempts.window_started_at
         END,
         failure_count = CASE
           WHEN morrow_admin.admin_login_attempts.window_started_at < now() - interval '15 minutes'
             THEN 1
           ELSE morrow_admin.admin_login_attempts.failure_count + 1
         END,
         blocked_until = CASE
           WHEN morrow_admin.admin_login_attempts.window_started_at < now() - interval '15 minutes'
             THEN NULL
           WHEN morrow_admin.admin_login_attempts.failure_count + 1 >= 5
             THEN now() + interval '15 minutes'
           ELSE morrow_admin.admin_login_attempts.blocked_until
         END,
         updated_at = now()`,
    [hashLoginKey(email, request)],
  );
}

export async function clearAdminLoginFailures(email: string, request: Request): Promise<void> {
  await authDatabase.query(
    "DELETE FROM morrow_admin.admin_login_attempts WHERE subject_hash = $1",
    [hashLoginKey(email, request)],
  );
}

function hashInvitationToken(token: string): string {
  return createHmac("sha256", getSecret()).update(token).digest("hex");
}

export async function getAdminInvitation(token: string) {
  const result = await authDatabase.query<{
    id: string;
    email: string;
    display_name: string;
    role_id: string;
    created_by: string;
    expires_at: string;
  }>(
    `SELECT id, email, display_name, role_id, created_by, expires_at::text AS expires_at
     FROM morrow_admin.admin_invitations
     WHERE token_hash = $1
       AND accepted_at IS NULL
       AND revoked_at IS NULL
       AND expires_at > now()
     LIMIT 1`,
    [hashInvitationToken(token)],
  );
  return result.rows[0] ?? null;
}

export async function acceptAdminInvitation({
  invitationId,
  userId,
  email,
  name,
  request,
}: {
  invitationId: string;
  userId: string;
  email: string;
  name: string;
  request: Request;
}): Promise<void> {
  const client = await authDatabase.connect();
  try {
    await client.query("BEGIN");
    const invitation = await client.query<{ role_id: string; created_by: string; email: string }>(
      `SELECT role_id, created_by, email
       FROM morrow_admin.admin_invitations
       WHERE id = $1
         AND accepted_at IS NULL
         AND revoked_at IS NULL
         AND expires_at > now()
       FOR UPDATE`,
      [invitationId],
    );
    const pending = invitation.rows[0];
    if (!pending) throw new Error("This invitation has expired or has already been used.");
    if (pending.email.toLowerCase() !== email.trim().toLowerCase()) {
      throw new Error("The invitation email does not match the new account.");
    }

    await client.query(
      `INSERT INTO morrow_admin.admin_memberships (user_id, created_by)
       VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET status = 'active', updated_at = now()`,
      [userId, pending.created_by],
    );
    await client.query(
      `INSERT INTO morrow_admin.admin_user_roles (user_id, role_id, assigned_by)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id, role_id) DO NOTHING`,
      [userId, pending.role_id, pending.created_by],
    );
    await client.query(
      "UPDATE morrow_admin.admin_invitations SET accepted_at = now() WHERE id = $1",
      [invitationId],
    );
    await writeAdminAuditWithClient(client, {
      principal: {
        userId,
        email,
        name,
        roles: [pending.role_id],
        permissions: [],
        twoFactorEnabled: false,
        requiresTwoFactor: false,
      },
      request,
      action: "admin.invitation.accepted",
      resourceType: "admin_invitation",
      resourceId: invitationId,
      afterValue: { userId, roleId: pending.role_id },
    });
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function revokeAdminInvitation(invitationId: string): Promise<void> {
  await authDatabase.query(
    "UPDATE morrow_admin.admin_invitations SET revoked_at = now() WHERE id = $1 AND accepted_at IS NULL",
    [invitationId],
  );
}

export async function listAdminNotifications(userId: string) {
  const result = await authDatabase.query<{
    id: string;
    event_type: string;
    payload: Record<string, string>;
    created_at: string;
    read_at: string | null;
  }>(
    `SELECT id, event_type, payload, created_at::text AS created_at, read_at::text AS read_at
     FROM morrow_admin.notifications
     WHERE recipient_user_id = $1
     ORDER BY created_at DESC
     LIMIT 50`,
    [userId],
  );
  return result.rows;
}

export async function markAdminNotificationRead(notificationId: string, userId: string): Promise<boolean> {
  const result = await authDatabase.query(
    `UPDATE morrow_admin.notifications
     SET read_at = COALESCE(read_at, now())
     WHERE id = $1 AND recipient_user_id = $2
     RETURNING id`,
    [notificationId, userId],
  );
  return result.rowCount === 1;
}

export async function listAdminAuditLogs(limit: number) {
  const result = await authDatabase.query(
    `SELECT id, actor_email AS "actorEmail", action, resource_type AS "resourceType",
            resource_id AS "resourceId", outcome, before_value AS "beforeValue",
            after_value AS "afterValue", ip_hash AS "ipHash", user_agent AS "userAgent",
            created_at::text AS "createdAt"
     FROM morrow_admin.audit_logs
     ORDER BY created_at DESC
     LIMIT $1`,
    [limit],
  );
  return result.rows;
}

export async function getActivityRetentionMonths(): Promise<number> {
  const result = await authDatabase.query<{ months: string | null }>(
    `SELECT value #>> '{}' AS months
     FROM morrow_admin.admin_settings
     WHERE key = 'activity_retention_months'`,
  );
  const months = Number(result.rows[0]?.months);
  if (!Number.isInteger(months) || months < 1 || months > 60) {
    throw new Error("The activity retention setting is invalid.");
  }
  return months;
}

export async function updateActivityRetentionMonths({
  months,
  principal,
  request,
}: {
  months: number;
  principal: AdminPrincipal;
  request: Request;
}): Promise<void> {
  const client = await authDatabase.connect();
  try {
    await client.query("BEGIN");
    const previous = await client.query<{ value: unknown }>(
      "SELECT value FROM morrow_admin.admin_settings WHERE key = 'activity_retention_months' FOR UPDATE",
    );
    await client.query(
      `INSERT INTO morrow_admin.admin_settings (key, value, updated_by, updated_at)
       VALUES ('activity_retention_months', $1::jsonb, $2, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [JSON.stringify(months), principal.userId],
    );
    await writeAdminAuditWithClient(client, {
      principal,
      request,
      action: "settings.activity_retention.updated",
      resourceType: "admin_setting",
      resourceId: "activity_retention_months",
      beforeValue: previous.rows[0]?.value ?? null,
      afterValue: months,
    });
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function purgeExpiredActivity(): Promise<{ retentionMonths: number; sessionsDeleted: number }> {
  const retentionMonths = await getActivityRetentionMonths();
  const result = await authDatabase.query(
    `DELETE FROM morrow_admin.activity_sessions
     WHERE started_at < now() - make_interval(months => $1)`,
    [retentionMonths],
  );
  return { retentionMonths, sessionsDeleted: result.rowCount ?? 0 };
}

export async function listAdminFeatureFlags() {
  const result = await authDatabase.query(
    `SELECT key, description, enabled, updated_at::text AS "updatedAt"
     FROM morrow_admin.feature_flags
     ORDER BY key`,
  );
  return result.rows;
}

export async function updateAdminFeatureFlag({
  key,
  enabled,
  principal,
  request,
}: {
  key: string;
  enabled: boolean;
  principal: AdminPrincipal;
  request: Request;
}): Promise<boolean> {
  const client = await authDatabase.connect();
  try {
    await client.query("BEGIN");
    const previous = await client.query<{ enabled: boolean }>(
      "SELECT enabled FROM morrow_admin.feature_flags WHERE key = $1 FOR UPDATE",
      [key],
    );
    if (!previous.rowCount) {
      await client.query("ROLLBACK");
      return false;
    }
    await client.query(
      `UPDATE morrow_admin.feature_flags
       SET enabled = $2, updated_by = $3, updated_at = now()
       WHERE key = $1`,
      [key, enabled, principal.userId],
    );
    await writeAdminAuditWithClient(client, {
      principal,
      request,
      action: "feature_flag.updated",
      resourceType: "feature_flag",
      resourceId: key,
      beforeValue: previous.rows[0],
      afterValue: { enabled },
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

export async function isCustomerSuspended(userId: string): Promise<boolean> {
  const result = await authDatabase.query(
    `SELECT 1
     FROM morrow_admin.customer_suspensions
     WHERE user_id = $1 AND reactivated_at IS NULL
     LIMIT 1`,
    [userId],
  );
  return result.rowCount === 1;
}

export async function listAdminCustomers({ limited, limit }: { limited: boolean; limit: number }) {
  const result = await authDatabase.query(
    `SELECT customer.id, customer.name,
            CASE WHEN $1::boolean
              THEN regexp_replace(customer.email, '^([^@])[^@]*(@.*)$', '\\1***\\2')
              ELSE customer.email
            END AS email,
            customer.created_at::text AS "createdAt",
            (suspension.user_id IS NOT NULL AND suspension.reactivated_at IS NULL) AS suspended,
            suspension.reason AS "suspensionReason"
     FROM morrow_auth."user" AS customer
     LEFT JOIN morrow_admin.customer_suspensions AS suspension ON suspension.user_id = customer.id
     ORDER BY customer.created_at DESC
     LIMIT $2`,
    [limited, limit],
  );
  return result.rows;
}

export async function updateCustomerSuspension({
  userId,
  suspend,
  reason,
  principal,
  request,
}: {
  userId: string;
  suspend: boolean;
  reason: string;
  principal: AdminPrincipal;
  request: Request;
}): Promise<boolean> {
  const client = await authDatabase.connect();
  try {
    await client.query("BEGIN");
    const customer = await client.query<{ id: string }>(
      `SELECT id FROM morrow_auth."user" WHERE id = $1 FOR UPDATE`,
      [userId],
    );
    if (!customer.rowCount) {
      await client.query("ROLLBACK");
      return false;
    }
    const previous = await client.query<{ reason: string; suspended_at: string }>(
      `SELECT reason, suspended_at::text
       FROM morrow_admin.customer_suspensions
       WHERE user_id = $1 AND reactivated_at IS NULL
       FOR UPDATE`,
      [userId],
    );
    if (suspend) {
      await client.query(
        `INSERT INTO morrow_admin.customer_suspensions
           (user_id, reason, suspended_by, suspended_at, reactivated_by, reactivated_at)
         VALUES ($1, $2, $3, now(), NULL, NULL)
         ON CONFLICT (user_id) DO UPDATE
         SET reason = EXCLUDED.reason, suspended_by = EXCLUDED.suspended_by,
             suspended_at = now(), reactivated_by = NULL, reactivated_at = NULL`,
        [userId, reason.trim(), principal.userId],
      );
    } else {
      await client.query(
        `UPDATE morrow_admin.customer_suspensions
         SET reactivated_by = $2, reactivated_at = now()
         WHERE user_id = $1 AND reactivated_at IS NULL`,
        [userId, principal.userId],
      );
    }
    await writeAdminAuditWithClient(client, {
      principal,
      request,
      action: suspend ? "customer.suspended" : "customer.reactivated",
      resourceType: "customer",
      resourceId: userId,
      beforeValue: previous.rows[0] ?? { suspended: false },
      afterValue: suspend ? { suspended: true, reason: reason.trim() } : { suspended: false },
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
