import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { isFinanceData } from "@/lib/finance";
import { FinanceVersionConflictError, saveFinanceData } from "@/lib/finance-store";
import { isCustomerSuspended } from "@/lib/admin-store";

const maxRequestBytes = 5 * 1024 * 1024;

export async function PUT(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return Response.json({ error: "Sign in to save finance data." }, { status: 401 });
  }
  if (await isCustomerSuspended(session.user.id)) {
    return Response.json({ error: "This account is suspended. Contact Morrow support." }, { status: 403 });
  }

  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxRequestBytes) {
    return Response.json({ error: "Finance data is too large to save." }, { status: 413 });
  }

  const body = await request.text();
  if (new TextEncoder().encode(body).byteLength > maxRequestBytes) {
    return Response.json({ error: "Finance data is too large to save." }, { status: 413 });
  }

  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    return Response.json({ error: "The finance data request is not valid JSON." }, { status: 400 });
  }
  if (!data || typeof data !== "object") {
    return Response.json({ error: "The finance data request is invalid." }, { status: 400 });
  }
  const payload = data as Record<string, unknown>;
  if (payload.userId !== session.user.id) {
    return Response.json({ error: "The signed-in account does not match this save request." }, { status: 403 });
  }
  const expectedVersion = payload.version;
  if (!(expectedVersion === null || (typeof expectedVersion === "string" && expectedVersion.length <= 64))) {
    return Response.json({ error: "The finance data version is invalid." }, { status: 400 });
  }
  if (!isFinanceData(payload.data)) {
    return Response.json({ error: "The finance data did not pass validation." }, { status: 400 });
  }

  try {
    const version = await saveFinanceData(session.user.id, payload.data, expectedVersion);
    return Response.json({ ok: true, version });
  } catch (error) {
    if (error instanceof FinanceVersionConflictError) {
      return Response.json({ error: error.message }, { status: 409 });
    }
    console.error("Unable to save finance data:", error);
    return Response.json({ error: "Unable to save finance data to your account." }, { status: 500 });
  }
}
