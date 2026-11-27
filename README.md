# Morrow

A responsive Next.js expense tracker with a dashboard, transaction search, monthly spending and budget cards, and PostgreSQL-backed authentication.

## Configure PostgreSQL authentication

1. Copy `.env.example` to `.env.local` and set `DATABASE_URL` to your PostgreSQL connection string.
2. Set `BETTER_AUTH_SECRET` to a unique random value of at least 32 characters and `BETTER_AUTH_URL` to the app's origin.
3. Configure `SMTP_URL` and `EMAIL_FROM` to enable password-reset email delivery.
4. Run `npm run db:migrate` to create Better Auth's tables in the dedicated `morrow_auth` schema.
5. Restart the Next.js server after changing `.env.local`.

The database user needs permission to create the `morrow_auth` schema and its tables. No existing public tables are modified.

## Run locally

From Command Prompt in the project folder:

```cmd
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) or [http://127.0.0.1:3000](http://127.0.0.1:3000).

## Routes

- `/` — authenticated expense overview
- `/sign-up` — create an account
- `/login` — email/password sign-in
- `/forgot-password` — send a password-reset email
- `/reset-password` — choose a new password from the email link

Authentication and account sessions are handled by Better Auth and PostgreSQL. Expense transactions are still demo data held in client state and are not saved to a database.

## Checks

```cmd
npm run lint
npm run build
```
