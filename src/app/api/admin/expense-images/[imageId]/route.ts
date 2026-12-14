import { z } from "zod";
import { authorizeAdmin } from "@/lib/admin";
import { errorResponse } from "@/lib/admin-api";
import { deleteExpenseImage, getExpenseImage } from "@/lib/admin-expense-store";

type RouteParams = { params: Promise<{ imageId: string }> };

export async function GET(request: Request, context: RouteParams) {
  const access = await authorizeAdmin(request, "expenses.read");
  if (access.response) return access.response;
  const { imageId } = await context.params;
  if (!z.uuid().safeParse(imageId).success) return errorResponse("The attachment identifier is invalid.");
  const thumbnail = new URL(request.url).searchParams.get("thumbnail") === "true";
  const image = await getExpenseImage(imageId, thumbnail);
  if (!image) return errorResponse("The attachment was not found.", 404);
  const headers = new Headers({
    "Content-Type": image.content_type,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  if (image.content_type === "application/pdf") {
    headers.set("Content-Disposition", "attachment; filename=\"expense-receipt.pdf\"");
    headers.set("Content-Security-Policy", "default-src 'none'; sandbox");
  }
  return new Response(new Uint8Array(image.content), { headers });
}

export async function DELETE(request: Request, context: RouteParams) {
  const access = await authorizeAdmin(request, "expenses.update");
  if (access.response) return access.response;
  const { imageId } = await context.params;
  if (!z.uuid().safeParse(imageId).success) return errorResponse("The attachment identifier is invalid.");
  try {
    const deleted = await deleteExpenseImage({
      imageId,
      principal: access.principal,
      request,
    });
    if (!deleted) return errorResponse("The attachment was not found.", 404);
    return Response.json({ ok: true });
  } catch (error) {
    console.error("Unable to delete expense attachment:", error);
    return errorResponse("Unable to delete the expense attachment.", 500);
  }
}
