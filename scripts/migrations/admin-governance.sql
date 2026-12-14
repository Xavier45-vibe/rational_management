CREATE SCHEMA IF NOT EXISTS morrow_admin;
CREATE SCHEMA IF NOT EXISTS morrow_finance;

CREATE TABLE IF NOT EXISTS morrow_admin.roles (
  id text PRIMARY KEY,
  name text NOT NULL UNIQUE,
  description text NOT NULL DEFAULT '',
  is_system boolean NOT NULL DEFAULT false,
  created_by text REFERENCES morrow_auth."user"(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS morrow_admin.permissions (
  id text PRIMARY KEY,
  description text NOT NULL
);

CREATE TABLE IF NOT EXISTS morrow_admin.role_permissions (
  role_id text NOT NULL REFERENCES morrow_admin.roles(id) ON DELETE CASCADE,
  permission_id text NOT NULL REFERENCES morrow_admin.permissions(id) ON DELETE CASCADE,
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS morrow_admin.admin_memberships (
  user_id text PRIMARY KEY REFERENCES morrow_auth."user"(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'revoked')),
  created_by text REFERENCES morrow_auth."user"(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS morrow_admin.admin_user_roles (
  user_id text NOT NULL REFERENCES morrow_admin.admin_memberships(user_id) ON DELETE CASCADE,
  role_id text NOT NULL REFERENCES morrow_admin.roles(id) ON DELETE RESTRICT,
  assigned_by text REFERENCES morrow_auth."user"(id) ON DELETE SET NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE IF NOT EXISTS morrow_admin.admin_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  display_name varchar(100) NOT NULL,
  role_id text NOT NULL REFERENCES morrow_admin.roles(id) ON DELETE RESTRICT,
  token_hash char(64) NOT NULL UNIQUE,
  created_by text NOT NULL REFERENCES morrow_auth."user"(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  revoked_at timestamptz,
  CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS admin_invitations_email_idx ON morrow_admin.admin_invitations (lower(email), created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS admin_invitations_pending_email_idx
  ON morrow_admin.admin_invitations (lower(email))
  WHERE accepted_at IS NULL AND revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS morrow_admin.customer_suspensions (
  user_id text PRIMARY KEY REFERENCES morrow_auth."user"(id) ON DELETE CASCADE,
  reason varchar(500) NOT NULL,
  suspended_by text NOT NULL REFERENCES morrow_auth."user"(id) ON DELETE RESTRICT,
  suspended_at timestamptz NOT NULL DEFAULT now(),
  reactivated_by text REFERENCES morrow_auth."user"(id) ON DELETE SET NULL,
  reactivated_at timestamptz
);

CREATE TABLE IF NOT EXISTS morrow_admin.admin_login_attempts (
  subject_hash char(64) PRIMARY KEY,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  failure_count integer NOT NULL DEFAULT 0 CHECK (failure_count >= 0),
  blocked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS morrow_admin.admin_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_by text REFERENCES morrow_auth."user"(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS morrow_admin.feature_flags (
  key text PRIMARY KEY,
  description text NOT NULL DEFAULT '',
  enabled boolean NOT NULL DEFAULT false,
  updated_by text REFERENCES morrow_auth."user"(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS morrow_admin.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id text REFERENCES morrow_auth."user"(id) ON DELETE SET NULL,
  actor_email text NOT NULL,
  action text NOT NULL,
  resource_type text NOT NULL,
  resource_id text,
  outcome text NOT NULL CHECK (outcome IN ('success', 'denied', 'failure')),
  before_value jsonb,
  after_value jsonb,
  ip_hash char(64),
  user_agent varchar(512),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON morrow_admin.audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_actor_idx ON morrow_admin.audit_logs (actor_user_id, created_at DESC);

CREATE OR REPLACE FUNCTION morrow_admin.reject_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Audit log records are immutable';
END;
$$;
DROP TRIGGER IF EXISTS audit_logs_immutable ON morrow_admin.audit_logs;
CREATE TRIGGER audit_logs_immutable
  BEFORE UPDATE OR DELETE ON morrow_admin.audit_logs
  FOR EACH ROW EXECUTE FUNCTION morrow_admin.reject_audit_log_mutation();

CREATE TABLE IF NOT EXISTS morrow_finance.expense_categories (
  id text PRIMARY KEY,
  name varchar(80) NOT NULL UNIQUE,
  icon varchar(40) NOT NULL DEFAULT 'more',
  is_active boolean NOT NULL DEFAULT true,
  created_by text REFERENCES morrow_auth."user"(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS morrow_finance.expenses (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES morrow_auth."user"(id) ON DELETE CASCADE,
  title varchar(120) NOT NULL,
  amount numeric NOT NULL CHECK (amount > 0),
  currency char(3) NOT NULL DEFAULT 'NGN',
  category_id text NOT NULL REFERENCES morrow_finance.expense_categories(id) ON DELETE RESTRICT,
  expense_date date NOT NULL,
  notes varchar(2000) NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'approved' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_by text NOT NULL REFERENCES morrow_auth."user"(id) ON DELETE RESTRICT,
  updated_by text REFERENCES morrow_auth."user"(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CHECK (currency ~ '^[A-Z]{3}$')
);
CREATE INDEX IF NOT EXISTS expenses_user_date_idx ON morrow_finance.expenses (user_id, expense_date DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS expenses_status_date_idx ON morrow_finance.expenses (status, expense_date DESC) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS morrow_finance.expense_tags (
  id text PRIMARY KEY,
  name varchar(50) NOT NULL UNIQUE,
  created_by text REFERENCES morrow_auth."user"(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS morrow_finance.expense_tag_links (
  expense_id text NOT NULL REFERENCES morrow_finance.expenses(id) ON DELETE CASCADE,
  tag_id text NOT NULL REFERENCES morrow_finance.expense_tags(id) ON DELETE RESTRICT,
  PRIMARY KEY (expense_id, tag_id)
);

CREATE TABLE IF NOT EXISTS morrow_finance.expense_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_id text NOT NULL REFERENCES morrow_finance.expenses(id) ON DELETE CASCADE,
  original_name varchar(255) NOT NULL,
  content_type text NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  byte_size integer NOT NULL CHECK (byte_size BETWEEN 1 AND 5242880),
  content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 5242880),
  thumbnail_type text,
  thumbnail bytea,
  uploaded_by text NOT NULL REFERENCES morrow_auth."user"(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS expense_images_expense_idx ON morrow_finance.expense_images (expense_id, created_at DESC);

CREATE TABLE IF NOT EXISTS morrow_admin.activity_consents (
  user_id text PRIMARY KEY REFERENCES morrow_auth."user"(id) ON DELETE CASCADE,
  policy_version text NOT NULL,
  granted_at timestamptz,
  revoked_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS morrow_admin.activity_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES morrow_auth."user"(id) ON DELETE CASCADE,
  started_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  end_reason text CHECK (end_reason IN ('logout', 'inactivity', 'tab_close', 'replaced', 'consent_revoked')),
  referrer text,
  device_type text,
  browser text,
  operating_system text,
  country_code char(2),
  ip_hash char(64),
  user_agent varchar(512),
  consent_version text NOT NULL
);
CREATE INDEX IF NOT EXISTS activity_sessions_user_started_idx ON morrow_admin.activity_sessions (user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS activity_sessions_live_idx ON morrow_admin.activity_sessions (last_seen_at DESC) WHERE ended_at IS NULL;

CREATE TABLE IF NOT EXISTS morrow_admin.activity_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES morrow_admin.activity_sessions(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES morrow_auth."user"(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN (
    'page_view', 'button_action', 'expense_added', 'expense_edited', 'expense_deleted',
    'image_uploaded', 'search', 'filter', 'export', 'error'
  )),
  page_path varchar(200) NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS activity_events_session_time_idx ON morrow_admin.activity_events (session_id, created_at);
CREATE INDEX IF NOT EXISTS activity_events_user_time_idx ON morrow_admin.activity_events (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS morrow_admin.feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES morrow_auth."user"(id) ON DELETE CASCADE,
  session_id uuid REFERENCES morrow_admin.activity_sessions(id) ON DELETE SET NULL,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  category text NOT NULL CHECK (category IN ('bug', 'idea', 'account', 'spending', 'other')),
  message varchar(3000) NOT NULL,
  status text NOT NULL DEFAULT 'unread' CHECK (status IN ('unread', 'replied', 'resolved')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS feedback_inbox_idx ON morrow_admin.feedback (status, created_at DESC);

CREATE TABLE IF NOT EXISTS morrow_admin.feedback_screenshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  feedback_id uuid NOT NULL REFERENCES morrow_admin.feedback(id) ON DELETE CASCADE,
  content_type text NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  byte_size integer NOT NULL CHECK (byte_size BETWEEN 1 AND 5242880),
  content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 5242880),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS morrow_admin.feedback_replies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  feedback_id uuid NOT NULL REFERENCES morrow_admin.feedback(id) ON DELETE CASCADE,
  author_user_id text NOT NULL REFERENCES morrow_auth."user"(id) ON DELETE RESTRICT,
  message varchar(3000) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS feedback_replies_feedback_idx ON morrow_admin.feedback_replies (feedback_id, created_at);

CREATE TABLE IF NOT EXISTS morrow_admin.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id text NOT NULL REFERENCES morrow_auth."user"(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);
CREATE INDEX IF NOT EXISTS notifications_recipient_idx ON morrow_admin.notifications (recipient_user_id, created_at DESC);

INSERT INTO morrow_admin.roles (id, name, description, is_system)
VALUES
  ('super_admin', 'Super Admin', 'Full access to administration, roles, settings, and audit records.', true),
  ('admin', 'Admin', 'Manage customer accounts, expenses, categories, KYC, and feedback.', true),
  ('customer_care', 'Customer Care', 'View limited profiles, activity timelines, and reply to feedback.', true),
  ('tech', 'Tech Department', 'View technical activity and health data and manage feature flags.', true),
  ('finance', 'Finance / Accountant', 'Review flagged expenses and export financial reports.', true),
  ('content_manager', 'Content Manager', 'Manage expense categories, tags, icons, and entry templates.', true),
  ('auditor', 'Auditor', 'Read-only access to reports, activity timelines, and audit history.', true)
ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description, is_system = true;

INSERT INTO morrow_admin.permissions (id, description)
VALUES
  ('admin.overview.read', 'View the admin overview'),
  ('admin.operators.read', 'View administrator memberships'),
  ('admin.operators.invite', 'Invite administrators'),
  ('admin.operators.manage', 'Suspend, reactivate, and assign administrator roles'),
  ('roles.read', 'View roles and permission grants'),
  ('roles.manage', 'Create custom roles and update permissions'),
  ('users.read', 'View customer profiles'),
  ('users.limited_read', 'View limited customer profiles'),
  ('users.suspend', 'Suspend customer accounts'),
  ('users.reactivate', 'Reactivate customer accounts'),
  ('kyc.review', 'Review customer identity submissions'),
  ('expenses.read', 'View customer expense entries'),
  ('expenses.create', 'Create customer expense entries'),
  ('expenses.update', 'Edit customer expense entries'),
  ('expenses.delete', 'Soft-delete customer expense entries'),
  ('expenses.restore', 'Restore soft-deleted customer expense entries'),
  ('expenses.import', 'Import customer expense entries from CSV'),
  ('expenses.review', 'Approve or reject flagged expense entries'),
  ('categories.manage', 'Manage expense categories and tags'),
  ('content.manage', 'Manage icons, receipt images, and entry templates'),
  ('reports.read', 'View financial reports'),
  ('reports.export', 'Export financial reports'),
  ('activity.read', 'View consented customer timelines'),
  ('activity.technical', 'View technical session and error telemetry'),
  ('feedback.read', 'View the feedback inbox'),
  ('feedback.reply', 'Reply to customer feedback'),
  ('feedback.resolve', 'Resolve customer feedback'),
  ('notifications.read', 'Read admin notifications'),
  ('logs.read', 'View system and error logs'),
  ('health.read', 'View API and system health'),
  ('feature_flags.manage', 'Manage feature flags'),
  ('audit.read', 'View immutable audit records'),
  ('settings.manage', 'Manage system settings and retention')
ON CONFLICT (id) DO UPDATE SET description = EXCLUDED.description;

INSERT INTO morrow_admin.role_permissions (role_id, permission_id)
SELECT 'super_admin', id FROM morrow_admin.permissions
ON CONFLICT DO NOTHING;

INSERT INTO morrow_admin.role_permissions (role_id, permission_id)
VALUES
  ('admin', 'admin.overview.read'), ('admin', 'admin.operators.read'),
  ('admin', 'users.read'), ('admin', 'users.suspend'), ('admin', 'users.reactivate'),
  ('admin', 'kyc.review'), ('admin', 'expenses.read'), ('admin', 'expenses.create'),
  ('admin', 'expenses.update'), ('admin', 'expenses.delete'), ('admin', 'expenses.restore'),
  ('admin', 'expenses.import'), ('admin', 'categories.manage'), ('admin', 'reports.read'),
  ('admin', 'activity.read'), ('admin', 'feedback.read'), ('admin', 'feedback.reply'),
  ('admin', 'feedback.resolve'), ('admin', 'notifications.read'),
  ('customer_care', 'users.limited_read'), ('customer_care', 'activity.read'),
  ('customer_care', 'feedback.read'), ('customer_care', 'feedback.reply'),
  ('customer_care', 'feedback.resolve'), ('customer_care', 'notifications.read'),
  ('tech', 'activity.technical'), ('tech', 'logs.read'), ('tech', 'health.read'),
  ('tech', 'feature_flags.manage'), ('tech', 'notifications.read'),
  ('finance', 'expenses.read'), ('finance', 'expenses.review'), ('finance', 'reports.read'),
  ('finance', 'reports.export'), ('finance', 'notifications.read'),
  ('content_manager', 'categories.manage'), ('content_manager', 'content.manage'),
  ('auditor', 'reports.read'), ('auditor', 'activity.read'), ('auditor', 'audit.read')
ON CONFLICT DO NOTHING;

INSERT INTO morrow_finance.expense_categories (id, name, icon)
VALUES
  ('food-drink', 'Food & drink', 'coffee'),
  ('shopping', 'Shopping', 'cart'),
  ('home', 'Home', 'home'),
  ('transport', 'Transport', 'car'),
  ('travel', 'Travel', 'plane'),
  ('salary', 'Salary', 'check'),
  ('other', 'Other', 'more')
ON CONFLICT (id) DO NOTHING;

INSERT INTO morrow_admin.admin_settings (key, value)
VALUES ('activity_retention_months', '12'::jsonb)
ON CONFLICT (key) DO NOTHING;

INSERT INTO morrow_admin.feature_flags (key, description, enabled)
VALUES
  ('admin_feedback_inbox', 'Enable the admin feedback inbox.', true),
  ('customer_activity_tracking', 'Enable opt-in activity session tracking.', true),
  ('admin_expense_attachments', 'Enable receipt image and PDF attachments.', true)
ON CONFLICT (key) DO NOTHING;

INSERT INTO morrow_finance.expenses (
  id, user_id, title, amount, currency, category_id, expense_date, notes, status, created_by, updated_by
)
SELECT
  entry.value ->> 'id',
  finance_data.user_id,
  left(entry.value ->> 'description', 120),
  CASE
    WHEN entry.value ->> 'amount' ~ '^[0-9]+([.][0-9]+)?$'
      THEN (entry.value ->> 'amount')::numeric
    ELSE NULL
  END,
  COALESCE(finance_data.data -> 'settings' ->> 'currency', 'NGN'),
  CASE lower(entry.value ->> 'category')
    WHEN 'food & drink' THEN 'food-drink'
    WHEN 'shopping' THEN 'shopping'
    WHEN 'home' THEN 'home'
    WHEN 'transport' THEN 'transport'
    WHEN 'travel' THEN 'travel'
    WHEN 'salary' THEN 'salary'
    ELSE 'other'
  END,
  CASE
    WHEN entry.value ->> 'date' ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'
      AND to_char(to_date(entry.value ->> 'date', 'YYYY-MM-DD'), 'YYYY-MM-DD') = entry.value ->> 'date'
      THEN (entry.value ->> 'date')::date
    ELSE NULL
  END,
  '',
  'approved',
  finance_data.user_id,
  finance_data.user_id
FROM morrow_finance.user_data AS finance_data
CROSS JOIN LATERAL jsonb_array_elements(
  CASE
    WHEN jsonb_typeof(finance_data.data -> 'transactions') = 'array'
      THEN finance_data.data -> 'transactions'
    ELSE '[]'::jsonb
  END
) AS entry(value)
WHERE entry.value ->> 'type' = 'Expense'
  AND entry.value ->> 'id' IS NOT NULL
  AND entry.value ->> 'description' IS NOT NULL
  AND entry.value ->> 'amount' ~ '^[0-9]+([.][0-9]+)?$'
  AND CASE
    WHEN entry.value ->> 'amount' ~ '^[0-9]+([.][0-9]+)?$'
      THEN (entry.value ->> 'amount')::numeric BETWEEN 0.01 AND 999999999999.99
    ELSE false
  END
  AND CASE
    WHEN entry.value ->> 'date' ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'
      THEN to_char(to_date(entry.value ->> 'date', 'YYYY-MM-DD'), 'YYYY-MM-DD') = entry.value ->> 'date'
    ELSE false
  END
ON CONFLICT (id) DO NOTHING;
