import "server-only";
import { adminAuth, authDatabase } from "@/lib/auth";
import { hasAdminPermission, type AdminPermission } from "@/lib/admin-permissions";

type AdminUserIdentity = {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
};

export type AdminPrincipal = {
  userId: string;
  email: string;
  name: string;
  roles: string[];
  permissions: string[];
  twoFactorEnabled: boolean;
  requiresTwoFactor: boolean;
};

export function isAdminEmail(email: string): boolean {
  const allowedEmails = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  return allowedEmails.includes(email.trim().toLowerCase());
}

export function isVerifiedAdmin(user: { email: string; emailVerified: boolean }): boolean {
  return user.emailVerified && isAdminEmail(user.email);
}

async function provisionBootstrapAdmin(user: AdminUserIdentity): Promise<void> {
  const client = await authDatabase.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["morrow-admin-bootstrap"]);
    await client.query(
      `INSERT INTO morrow_admin.admin_memberships (user_id, created_by)
       VALUES ($1, $1)
       ON CONFLICT (user_id) DO NOTHING`,
      [user.id],
    );
    await client.query(
      `INSERT INTO morrow_admin.admin_user_roles (user_id, role_id, assigned_by)
       VALUES ($1, 'super_admin', $1)
       ON CONFLICT (user_id, role_id) DO NOTHING`,
      [user.id],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function getAdminPrincipal(user: AdminUserIdentity): Promise<AdminPrincipal | null> {
  if (!user.emailVerified) return null;
  if (isAdminEmail(user.email)) await provisionBootstrapAdmin(user);

  const result = await authDatabase.query<{
    status: string;
    roles: string[];
    permissions: string[];
    two_factor_enabled: boolean;
  }>(
    `SELECT membership.status,
            COALESCE(array_agg(DISTINCT role.id) FILTER (WHERE role.id IS NOT NULL), ARRAY[]::text[]) AS roles,
            COALESCE(array_agg(DISTINCT permission.id) FILTER (WHERE permission.id IS NOT NULL), ARRAY[]::text[]) AS permissions,
            COALESCE(auth_user."twoFactorEnabled", false) AS two_factor_enabled
     FROM morrow_admin.admin_memberships AS membership
     JOIN morrow_auth."user" AS auth_user ON auth_user.id = membership.user_id
     LEFT JOIN morrow_admin.admin_user_roles AS user_role ON user_role.user_id = membership.user_id
     LEFT JOIN morrow_admin.roles AS role ON role.id = user_role.role_id
     LEFT JOIN morrow_admin.role_permissions AS role_permission ON role_permission.role_id = role.id
     LEFT JOIN morrow_admin.permissions AS permission ON permission.id = role_permission.permission_id
     WHERE membership.user_id = $1
     GROUP BY membership.status, auth_user."twoFactorEnabled"`,
    [user.id],
  );
  const row = result.rows[0];
  if (!row || row.status !== "active") return null;
  const roles = row.roles;
  return {
    userId: user.id,
    email: user.email,
    name: user.name,
    roles,
    permissions: row.permissions,
    twoFactorEnabled: row.two_factor_enabled,
    requiresTwoFactor: roles.some((role) => role === "super_admin" || role === "admin"),
  };
}

export async function isAdminMember(email: string): Promise<boolean> {
  if (isAdminEmail(email)) return true;
  const result = await authDatabase.query(
    `SELECT 1
     FROM morrow_auth."user" AS auth_user
     JOIN morrow_admin.admin_memberships AS membership ON membership.user_id = auth_user.id
     WHERE lower(auth_user.email) = lower($1)
       AND membership.status = 'active'
     LIMIT 1`,
    [email.trim()],
  );
  return result.rowCount === 1;
}

export async function authorizeAdmin(
  request: Request,
  permission: AdminPermission,
  options: { allowTwoFactorSetup?: boolean } = {},
): Promise<{ principal: AdminPrincipal; response?: never } | { principal?: never; response: Response }> {
  const session = await adminAuth.api.getSession({ headers: request.headers });
  if (!session) {
    return { response: Response.json({ error: "Sign in to continue." }, { status: 401 }) };
  }
  if (!session.user.emailVerified) {
    return { response: Response.json({ error: "Verify your administrator email first." }, { status: 403 }) };
  }

  const principal = await getAdminPrincipal({
    id: session.user.id,
    email: session.user.email,
    name: session.user.name,
    emailVerified: session.user.emailVerified,
  });
  if (!principal) {
    return { response: Response.json({ error: "Admin access is not enabled for this account." }, { status: 403 }) };
  }
  if (principal.requiresTwoFactor && !principal.twoFactorEnabled && !options.allowTwoFactorSetup) {
    return {
      response: Response.json(
        { error: "Set up an authenticator before using the admin workspace.", code: "TWO_FACTOR_REQUIRED" },
        { status: 403 },
      ),
    };
  }
  if (!hasAdminPermission(principal.permissions, permission)) {
    return { response: Response.json({ error: "You do not have permission to perform this action." }, { status: 403 }) };
  }
  return { principal };
}
