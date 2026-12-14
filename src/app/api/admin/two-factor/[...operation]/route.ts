import { adminAuth } from "@/lib/auth";
import { authorizeAdmin } from "@/lib/admin";
import { errorResponse } from "@/lib/admin-api";

type RouteParams = { params: Promise<{ operation: string[] }> };

const signInOperations = new Set(["verify-totp", "verify-backup-code"]);
const sessionOperations = new Set([
  "enable",
  "disable",
  "generate-backup-codes",
  "get-totp-uri",
]);

export async function POST(request: Request, context: RouteParams) {
  const { operation } = await context.params;
  if (operation.length !== 1) return errorResponse("The two-factor operation was not found.", 404);
  const action = operation[0];
  if (!signInOperations.has(action) && !sessionOperations.has(action)) {
    return errorResponse("The two-factor operation was not found.", 404);
  }
  if (sessionOperations.has(action)) {
    const access = await authorizeAdmin(request, "admin.overview.read", { allowTwoFactorSetup: true });
    if (access.response) return access.response;
    if (action === "disable" && access.principal.requiresTwoFactor) {
      return errorResponse("Two-factor authentication is required for this administrator role.", 403);
    }
  }
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > 8192) {
    return errorResponse("The two-factor request is too large.", 413);
  }
  const body = await request.arrayBuffer();
  if (body.byteLength > 8192) return errorResponse("The two-factor request is too large.", 413);
  const headers = new Headers(request.headers);
  headers.set("Content-Type", request.headers.get("content-type") ?? "application/json");
  headers.delete("content-length");
  headers.delete("content-encoding");
  headers.delete("host");
  const authRequest = new Request(
    new URL(`/api/auth/two-factor/${action}`, request.url),
    { method: "POST", headers, body },
  );
  return adminAuth.handler(authRequest);
}
