# Morrow

A responsive Next.js expense tracker with PostgreSQL-backed authentication, per-account finance records, and an internal KYC review page.

## Configure PostgreSQL authentication

1. Copy `.env.example` to `.env.local` and set `DATABASE_URL` to your PostgreSQL connection string.
2. Set `BETTER_AUTH_SECRET` to a unique random value of at least 32 characters and `BETTER_AUTH_URL` to the app's origin.
3. Configure `SMTP_URL` and `EMAIL_FROM` to enable password-reset email delivery.
4. Set `ADMIN_EMAILS` to a comma-separated list of administrator account email addresses.
5. Run `npm run db:migrate` to create the authentication tables in `morrow_auth`, finance data in `morrow_finance`, and KYC records in `morrow_compliance`.
6. Restart the Next.js server after changing `.env.local`.

The database user needs permission to create all three schemas and their tables. No existing public tables are modified. No admin accounts are enabled until `ADMIN_EMAILS` is configured.

## Set up the Super Admin allowlist in Vercel

1. Open the Vercel dashboard and select the Morrow project.
2. Go to **Settings → Environment Variables** and choose **Add New**.
3. Set **Key** to `ADMIN_EMAILS`.
4. Set **Value** to the exact email address for the first Super Admin, for example `admin@example.com`. For multiple addresses, separate them with commas, such as `admin@example.com,finance@example.com`.
5. Select the environments where the allowlist should apply (usually **Production**, and optionally **Preview** and **Development**) and save.
6. Redeploy the project so the new environment variable is loaded.
7. The allowlisted person registers at `/admin/sign-up`, opens the verification email, then signs in at `/admin/login`. Super Admin access is provisioned after the email is verified; authenticator setup is required before entering the admin workspace.

Admin registration and verification email require `SMTP_URL` and `EMAIL_FROM` to be configured in the same Vercel project. Do not put an email password or SMTP credential in `ADMIN_EMAILS`; those belong only in the corresponding secret environment variable.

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
- `/kyc` — submit basic customer details for internal review
- `/admin/login` — dedicated administrator sign-in
- `/admin/sign-up` — register an administrator account
- `/admin` — restricted account directory and KYC review
- `/sign-up` — create an account
- `/login` — email/password sign-in
- `/forgot-password` — send a password-reset email
- `/reset-password` — choose a new password from the email link

Authentication, account sessions, finance preferences, and transactions are stored in PostgreSQL. Finance records are isolated by the signed-in account.

## Finance settings and records

The dashboard uses Nigerian naira (NGN), DD/MM/YYYY dates, Monday week starts, calendar-month budgets, Cash as the default account, and two decimal places. Opening balance, monthly budget, monthly income goal, date format, week start, account name, and rounding can be changed in Settings and saved with the settings button.

Transactions support expenses, income, and transfers. Existing finance data in browser storage is automatically migrated to PostgreSQL the next time that account opens the dashboard, then the old browser copy is removed after the database save succeeds. Use Settings to download a CSV transaction export or a JSON backup.

## Customer identity and administrator access

The KYC page collects a legal name, date of birth, phone number, and residential address for internal review. The workflow does not accept or store document uploads, verify identities against government or financial institution records, or request NIN/BVN values. Configure `ADMIN_EMAILS` with exact account email addresses to grant access to the separate `/admin` portal and related APIs. Administrators can register through `/admin/sign-up` only when their email is allowlisted, then use `/admin/login`. The admin portal uses the same underlying authentication accounts; new registrations do not receive admin privileges unless their email is configured in `ADMIN_EMAILS`. Any legacy document metadata or files created by older versions are not accessed or deleted by this application.

## Checks

```cmd
npm run lint
npm run build
```
