import { betterAuth } from "better-auth";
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
  emailAndPassword: {
    enabled: true as const,
    sendResetPassword: async ({ user, url }: { user: { email: string }; url: string }) => {
      const smtpUrl = process.env.SMTP_URL;
      const emailFrom = process.env.EMAIL_FROM;
      if (!smtpUrl || !emailFrom) {
        throw new Error("Password reset email requires SMTP_URL and EMAIL_FROM.");
      }

      const nodemailer = await import("nodemailer");
      const transporter = nodemailer.default.createTransport(smtpUrl);
      await transporter.sendMail({
        from: emailFrom,
        to: user.email,
        subject: "Reset your Morrow password",
        text: `Use this link to reset your Morrow password: ${url}`,
        html: `<p>Use this link to reset your Morrow password:</p><p><a href="${url}">Choose a new password</a></p>`,
      });
    },
  },
};

export const auth = betterAuth(authOptions);
