import { adminAuth } from "@/lib/auth";

export async function POST(request: Request) {
  const headers = new Headers(request.headers);
  headers.delete("content-length");
  headers.delete("content-encoding");
  headers.delete("host");
  const body = request.body ? await request.arrayBuffer() : undefined;
  return adminAuth.handler(new Request(new URL("/api/auth/sign-out", request.url), {
    method: "POST",
    headers,
    body,
  }));
}
