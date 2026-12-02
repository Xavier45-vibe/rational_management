import { isAdminEmail } from "@/lib/admin";
import { auth } from "@/lib/auth";

const maxRequestBytes = 4096;

export async function POST(request: Request) {
  const body = await request.text();
  if (new TextEncoder().encode(body).byteLength > maxRequestBytes) {
    return Response.json({ message: "The sign-up request is too large." }, { status: 413 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return Response.json({ message: "Enter valid account details." }, { status: 400 });
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return Response.json({ message: "Enter valid account details." }, { status: 400 });
  }

  const email = (payload as { email?: unknown }).email;
  if (typeof email !== "string" || !isAdminEmail(email)) {
    return Response.json({ message: "This email is not enabled for administrator registration." }, { status: 403 });
  }

  const authRequest = new Request(new URL("/api/auth/sign-up/email", request.url), {
    method: "POST",
    headers: request.headers,
    body,
  });
  return auth.handler(authRequest);
}
