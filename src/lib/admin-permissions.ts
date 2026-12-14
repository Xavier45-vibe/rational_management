export const adminPermissionIds = [
  "admin.overview.read",
  "admin.operators.read",
  "admin.operators.invite",
  "admin.operators.manage",
  "roles.read",
  "roles.manage",
  "users.read",
  "users.limited_read",
  "users.suspend",
  "users.reactivate",
  "kyc.review",
  "expenses.read",
  "expenses.create",
  "expenses.update",
  "expenses.delete",
  "expenses.restore",
  "expenses.import",
  "expenses.review",
  "categories.manage",
  "content.manage",
  "reports.read",
  "reports.export",
  "activity.read",
  "activity.technical",
  "feedback.read",
  "feedback.reply",
  "feedback.resolve",
  "notifications.read",
  "logs.read",
  "health.read",
  "feature_flags.manage",
  "audit.read",
  "settings.manage",
] as const;

export type AdminPermission = (typeof adminPermissionIds)[number];

export const adminRoleIds = [
  "super_admin",
  "admin",
  "customer_care",
  "tech",
  "finance",
  "content_manager",
  "auditor",
] as const;

export type AdminRoleId = (typeof adminRoleIds)[number];

export const adminRoleLabels: Record<AdminRoleId, string> = {
  super_admin: "Super Admin",
  admin: "Admin",
  customer_care: "Customer Care",
  tech: "Tech Department",
  finance: "Finance / Accountant",
  content_manager: "Content Manager",
  auditor: "Auditor",
};

export const adminRolePermissionSeeds: Record<AdminRoleId, readonly AdminPermission[]> = {
  super_admin: adminPermissionIds,
  admin: [
    "admin.overview.read",
    "admin.operators.read",
    "users.read",
    "users.suspend",
    "users.reactivate",
    "kyc.review",
    "expenses.read",
    "expenses.create",
    "expenses.update",
    "expenses.delete",
    "expenses.restore",
    "expenses.import",
    "categories.manage",
    "reports.read",
    "activity.read",
    "feedback.read",
    "feedback.reply",
    "feedback.resolve",
    "notifications.read",
  ],
  customer_care: [
    "users.limited_read",
    "activity.read",
    "feedback.read",
    "feedback.reply",
    "feedback.resolve",
    "notifications.read",
  ],
  tech: [
    "activity.technical",
    "logs.read",
    "health.read",
    "feature_flags.manage",
    "notifications.read",
  ],
  finance: [
    "expenses.read",
    "expenses.review",
    "reports.read",
    "reports.export",
    "notifications.read",
  ],
  content_manager: [
    "categories.manage",
    "content.manage",
  ],
  auditor: [
    "reports.read",
    "activity.read",
    "audit.read",
  ],
};

export function hasAdminPermission(
  permissions: readonly string[],
  required: AdminPermission,
): boolean {
  return permissions.includes(required);
}

export function isAdminRoleId(value: string): value is AdminRoleId {
  return (adminRoleIds as readonly string[]).includes(value);
}
