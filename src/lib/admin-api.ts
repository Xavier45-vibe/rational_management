import "server-only";
import { z, type ZodType } from "zod";

export async function readValidatedJson<T>(
  request: Request,
  schema: ZodType<T>,
  maxBytes = 16_384,
): Promise<{ ok: true; data: T } | { ok: false; response: Response }> {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return { ok: false, response: Response.json({ error: "The request is too large." }, { status: 413 }) };
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    return { ok: false, response: Response.json({ error: "The request is too large." }, { status: 413 }) };
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return { ok: false, response: Response.json({ error: "The request is not valid JSON." }, { status: 400 }) };
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return {
      ok: false,
      response: Response.json(
        { error: "Check the submitted fields.", issues: z.treeifyError(parsed.error) },
        { status: 400 },
      ),
    };
  }
  return { ok: true, data: parsed.data };
}

export function errorResponse(message: string, status = 400) {
  return Response.json({ error: message }, { status });
}
