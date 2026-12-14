import { betterAuth } from "better-auth";
import { twoFactor } from "better-auth/plugins";
import { Pool } from "pg";

const databaseUrl = process.env.DATABASE_URL;
const secret = process.env.BETTER_AUTH_SECRET;
const baseURL = process.env.BETTER_AUTH_URL ?? "http://localhost:3000";
const vercelTrustedOrigins = [
  process.env.VERCEL_URL,
  process.env.VERCEL_BRANCH_URL,
  process.env.VERCEL_PROJECT_PRODUCTION_URL,
]
  .filter((hostname): hostname is string => Boolean(hostname?.trim()))
  .map((hostname) => `https://${hostname.trim()}`);

if (!databaseUrl) {
  throw new Error("DATABASE_URL must be configured to use authentication.");
}

if (!secret) {
  throw new Error("BETTER_AUTH_SECRET must be configured to use authentication.");
}

export const authDatabase = new Pool({
  connectionString: databaseUrl,
  options: "-c search_path=morrow_auth,public",
});

async function sendAuthEmail({
  to,
  subject,
  text,
  html,
}: {
  to: string;
  subject: string;
  text: string;
  html?: string;
}) {
  const smtpUrl = process.env.SMTP_URL;
  const emailFrom = process.env.EMAIL_FROM;
  if (!smtpUrl || !emailFrom) {
    throw new Error("Authentication email requires SMTP_URL and EMAIL_FROM.");
  }

  const nodemailer = await import("nodemailer");
  const transporter = nodemailer.default.createTransport(smtpUrl);
  await transporter.sendMail({ from: emailFrom, to, subject, text, html });
}

export async function sendAdminInvitationEmail({
  to,
  name,
  role,
  invitationUrl,
}: {
  to: string;
  name: string;
  role: string;
  invitationUrl: string;
}) {
  await sendAuthEmail({
    to,
    subject: "You're invited to Morrow Admin",
    text: `Hello ${name},\n\nYou have been invited to Morrow Admin as ${role}. Open this one-time link to create your password and activate your account:\n${invitationUrl}\n\nThe link expires in 24 hours. If you did not expect this invitation, you can ignore this message.`,
  });
}

export const authOptions = {
  appName: "Morrow",
  baseURL,
  trustedOrigins: [
    baseURL,
    ...vercelTrustedOrigins,
    ...(baseURL === "http://localhost:3000" ? ["http://127.0.0.1:3000"] : []),
    ...(baseURL === "http://127.0.0.1:3000" ? ["http://localhost:3000"] : []),
  ],
  secret,
  database: authDatabase,
  emailVerification: {
    autoSignInAfterVerification: true,
  },
  emailAndPassword: {
    enabled: true as const,
    sendResetPassword: async ({ user, url }: { user: { email: string }; url: string }) => {
      await sendAuthEmail({
        to: user.email,
        subject: "Reset your Morrow password",
        text: `Use this link to reset your Morrow password: ${url}`,
        html: `<p>Use this link to reset your Morrow password:</p><p><a href="${url}">Choose a new password</a></p>`,
      });
    },
  },
};

export const auth = betterAuth(authOptions);

export const adminAuthOptions = {
  ...authOptions,
  advanced: {
    cookiePrefix: "morrow-admin",
  },
  session: {
    expiresIn: 60 * 30,
    updateAge: 60 * 5,
  },
  emailAndPassword: {
    ...authOptions.emailAndPassword,
    requireEmailVerification: true,
  },
  emailVerification: {
    autoSignInAfterVerification: true,
    sendOnSignUp: true,
    sendVerificationEmail: async ({ user, url }: { user: { email: string }; url: string }) => {
      await sendAuthEmail({
        to: user.email,
        subject: "Verify your Morrow Admin email",
        text: `Verify your email address to activate Morrow Admin: ${url}`,
      });
    },
  },
  plugins: [
    twoFactor({
      issuer: "Morrow",
      accountLockout: {
        enabled: true,
        maxFailedAttempts: 5,
        durationSeconds: 15 * 60,
      },
    }),
  ],
};

export const adminAuth = betterAuth(adminAuthOptions);
