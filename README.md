# Morrow

A responsive Next.js expense tracker with PostgreSQL-backed authentication, per-account finance records, and an internal KYC review page.

## Configure PostgreSQL authentication

1. Copy `.env.example` to `.env.local` and set `DATABASE_URL` to your PostgreSQL connection string.
2. Set `BETTER_AUTH_SECRET` to a unique random value of at least 32 characters and `BETTER_AUTH_URL` to the app's origin.
3. Configure `SMTP_URL` and `EMAIL_FROM` to enable password-reset email delivery.
4. Set `ADMIN_EMAILS` to a comma-separated list of administrator account email addresses.
5. Run `npm run db:migrate` to create the authentication tables in `morrow_auth`, finance data in `morrow_finance`, and KYC records and document metadata in `morrow_compliance`.
6. Restart the Next.js server after changing `.env.local`.

The database user needs permission to create all three schemas and their tables. No existing public tables are modified. No admin accounts are enabled until `ADMIN_EMAILS` is configured.

## Private KYC document storage

New KYC document uploads are disabled. Previously stored files and their metadata are preserved, and authorized users and administrators can still access or delete them. To manage existing files, configure a private Cloudflare R2 bucket through its S3-compatible API:

1. Create an R2 bucket and keep public access disabled.
2. Create bucket-scoped R2 credentials with object read and delete permissions.
3. Set `KYC_R2_ACCOUNT_ID`, `KYC_R2_ACCESS_KEY_ID`, `KYC_R2_SECRET_ACCESS_KEY`, and `KYC_R2_BUCKET` in `.env.local`.
4. Restart the dev server. Admin Settings shows whether the required environment values are present; bucket permissions are checked when an existing file is opened or deleted.

Existing files are never made public. The app does not currently provide account deletion; the database prevents deleting an account while its external documents still have metadata, so remove those files first to avoid leaving objects behind.

## Run locally

From Command Prompt in the project folder:

```cmd
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) or [http://127.0.0.1:3000](http://127.0.0.1:3000).

## Routes

- `/` — authenticated expense overview
- `/transactions` — searchable income, expenses, and transfers
- `/budgets` — monthly budget tracking
- `/reports` — weekly and category spending reports
- `/settings` — NGN-only preferences and data exports
- `/profile` — update your account name
- `/kyc` — submit basic customer details and manage any previously stored KYC documents
- `/admin` — restricted account directory, document review, and KYC review
- `/admin/settings` — check private storage configuration for existing documents
- `/sign-up` — create an account
- `/login` — email/password sign-in
- `/forgot-password` — send a password-reset email
- `/reset-password` — choose a new password from the email link

Authentication, account sessions, finance preferences, and transactions are stored in PostgreSQL. Finance records are isolated by the signed-in account.

## Finance settings and records

The dashboard uses Nigerian naira (NGN), DD/MM/YYYY dates, Monday week starts, calendar-month budgets, Cash as the default account, and two decimal places. Opening balance, monthly budget, monthly income goal, date format, week start, account name, and rounding can be changed in Settings and saved with the settings button.

Transactions support expenses, income, and transfers. Existing finance data in browser storage is automatically migrated to PostgreSQL the next time that account opens the dashboard, then the old browser copy is removed after the database save succeeds. Use Settings to download a CSV transaction export or a JSON backup.

## Customer identity and administrator access

The KYC page collects a legal name, date of birth, phone number, and residential address. Submissions and any existing document metadata are stored in the dedicated `morrow_compliance` schema; stored document contents remain in private R2 storage. New document uploads and document requirements are disabled; existing documents are not automatically deleted. This workflow does not verify identities against government or financial institution records and does not request NIN/BVN values or government identity documents. Configure `ADMIN_EMAILS` with exact account email addresses to grant access to the `/admin` area and related APIs. New registrations do not receive admin privileges.

## Checks

```cmd
npm run lint
npm run build
```
