import { z } from "zod";
import { acceptAdminInvitation, getAdminInvitation } from "@/lib/admin-store";
import { isAdminEmail } from "@/lib/admin";
import { readValidatedJson, errorResponse } from "@/lib/admin-api";
import { adminAuth, auth, authDatabase } from "@/lib/auth";

const signUpSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.email().max(254),
  password: z.string().min(8).max(128),
  inviteToken: z.string().min(32).max(128).optional(),
});

export async function POST(request: Request) {
  const body = await readValidatedJson(request, signUpSchema, 4096);
  if (!body.ok) return body.response;
  const { name, password, inviteToken } = body.data;
  const email = body.data.email.trim().toLowerCase();

  if (inviteToken) {
    const invitation = await getAdminInvitation(inviteToken);
    if (!invitation || invitation.email.toLowerCase() !== email) {
      return errorResponse("This admin invitation is invalid, expired, or for another email.", 403);
    }

    const session = await auth.api.getSession({ headers: request.headers });
    if (session?.user.email.toLowerCase() === email) {
      await acceptAdminInvitation({
        invitationId: invitation.id,
        userId: session.user.id,
        email,
        name: session.user.name,
        request,
      });
      return Response.json({ status: true, message: "Admin access is ready. Sign in to the admin workspace." });
    }
    if (session) return errorResponse("Sign out before accepting an invitation for another email.", 403);

    const existingAccount = await authDatabase.query<{ id: string }>(
      `SELECT id FROM morrow_auth."user" WHERE lower(email) = lower($1) LIMIT 1`,
      [email],
    );
    if (existingAccount.rowCount) {
      return errorResponse("Sign in to your existing account before accepting this invitation.", 409);
    }
    if (!process.env.SMTP_URL || !process.env.EMAIL_FROM) {
      return errorResponse("Admin email verification is not configured.", 503);
    }
    const authRequest = new Request(new URL("/api/auth/sign-up/email", request.url), {
      method: "POST",
      headers: new Headers({
        "Content-Type": "application/json",
        Origin: request.headers.get("origin") ?? new URL(request.url).origin,
      }),
      body: JSON.stringify({
        name,
        email,
        password,
        callbackURL: new URL("/admin/login?verified=1", request.url).toString(),
      }),
    });
    const authResponse = await adminAuth.handler(authRequest);
    if (!authResponse.ok) return authResponse;

    try {
      const newUser = await authDatabase.query<{ id: string; name: string }>(
        `SELECT id, name FROM morrow_auth."user" WHERE lower(email) = lower($1) LIMIT 1`,
        [email],
      );
      const user = newUser.rows[0];
      if (!user) throw new Error("The new administrator account was not created.");
      await acceptAdminInvitation({
        invitationId: invitation.id,
        userId: user.id,
        email,
        name: user.name,
        request,
      });
    } catch (error) {
      console.error("Unable to activate invited administrator:", error);
      return errorResponse("The account was created, but the invitation could not be activated. Contact a Super Admin.", 500);
    }
    return authResponse;
  }

  if (!isAdminEmail(email)) return Response.json({ status: true });
  if (!process.env.SMTP_URL || !process.env.EMAIL_FROM) {
    return errorResponse("Admin email verification is not configured.", 503);
  }

  const authHeaders = new Headers(request.headers);
  authHeaders.set("Content-Type", "application/json");
  authHeaders.delete("content-length");
  authHeaders.delete("content-encoding");
  const authRequest = new Request(new URL("/api/auth/sign-up/email", request.url), {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      name,
      email,
      password,
      callbackURL: new URL("/admin/login?verified=1", request.url).toString(),
    }),
  });
  return adminAuth.handler(authRequest);
}
