import { z } from "zod";
import { isAdminMember } from "@/lib/admin";
import { readValidatedJson } from "@/lib/admin-api";
import { adminAuth } from "@/lib/auth";
import {
  clearAdminLoginFailures,
  isAdminLoginBlocked,
  recordAdminLoginFailure,
} from "@/lib/admin-store";

const signInSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(128),
});

export async function POST(request: Request) {
  const body = await readValidatedJson(request, signInSchema, 4096);
  if (!body.ok) return body.response;
  const email = body.data.email.trim().toLowerCase();
  if (await isAdminLoginBlocked(email, request)) {
    return Response.json(
      { message: "Too many sign-in attempts. Try again in 15 minutes." },
      { status: 429, headers: { "Retry-After": "900" } },
    );
  }
  if (!(await isAdminMember(email))) {
    await recordAdminLoginFailure(email, request);
    return Response.json({ message: "Invalid email or password." }, { status: 401 });
  }

  const authHeaders = new Headers(request.headers);
  authHeaders.set("Content-Type", "application/json");
  authHeaders.delete("content-length");
  authHeaders.delete("content-encoding");
  const authRequest = new Request(new URL("/api/auth/sign-in/email", request.url), {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ email, password: body.data.password }),
  });
  const response = await adminAuth.handler(authRequest);
  if (response.ok) {
    await clearAdminLoginFailures(email, request);
  } else {
    await recordAdminLoginFailure(email, request);
  }
  return response;
}
