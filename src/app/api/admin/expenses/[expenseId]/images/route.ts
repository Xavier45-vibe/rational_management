import sharp from "sharp";
import { authorizeAdmin } from "@/lib/admin";
import { errorResponse } from "@/lib/admin-api";
import { addExpenseImages } from "@/lib/admin-expense-store";

type RouteParams = { params: Promise<{ expenseId: string }> };
const maxFileSize = 5 * 1024 * 1024;
const maxFiles = 5;

function safeFileName(name: string) {
  return name.replace(/[\\/\x00-\x1f\x7f]/g, "_").slice(0, 255) || "attachment";
}

export async function POST(request: Request, context: RouteParams) {
  const access = await authorizeAdmin(request, "expenses.update");
  if (access.response) return access.response;
  const { expenseId } = await context.params;
  if (!expenseId || expenseId.length > 128) return errorResponse("The expense identifier is invalid.");
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxFiles * maxFileSize + 32_768) {
    return errorResponse("The attachment request is too large.", 413);
  }
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return errorResponse("The attachment form could not be read.");
  }
  const files = formData.getAll("files");
  if (!files.length || files.length > maxFiles || files.some((file) => !(file instanceof File))) {
    return errorResponse(`Choose between one and ${maxFiles} attachments.`);
  }
  const prepared: { originalName: string; contentType: string; bytes: Buffer; thumbnail: Buffer | null }[] = [];
  for (const entry of files) {
    if (!(entry instanceof File) || entry.size < 1 || entry.size > maxFileSize) {
      return errorResponse("Each attachment must be between 1 byte and 5 MB.");
    }
    const bytes = Buffer.from(await entry.arrayBuffer());
    const originalName = safeFileName(entry.name);
    if (entry.type === "application/pdf") {
      if (bytes.subarray(0, 5).toString("ascii") !== "%PDF-") {
        return errorResponse(`${originalName} is not a valid PDF file.`);
      }
      prepared.push({ originalName, contentType: "application/pdf", bytes, thumbnail: null });
      continue;
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(entry.type)) {
      return errorResponse("Attachments must be JPG, PNG, WEBP, or PDF files.");
    }
    try {
      const source = sharp(bytes, { limitInputPixels: 40_000_000 });
      const metadata = await source.metadata();
      const expectedFormat = entry.type === "image/jpeg" ? "jpeg" : entry.type.slice("image/".length);
      if (metadata.format !== expectedFormat) return errorResponse(`${originalName} does not match its declared image type.`);
      const main = await sharp(bytes, { limitInputPixels: 40_000_000 })
        .rotate()
        .resize({ width: 2400, height: 2400, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer();
      const thumbnail = await sharp(bytes, { limitInputPixels: 40_000_000 })
        .rotate()
        .resize({ width: 360, height: 360, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 72 })
        .toBuffer();
      if (main.byteLength > maxFileSize || thumbnail.byteLength > maxFileSize) {
        return errorResponse(`${originalName} is too large after image processing.`);
      }
      prepared.push({ originalName, contentType: "image/webp", bytes: main, thumbnail });
    } catch (error) {
      console.error("Unable to process expense image:", error);
      return errorResponse(`${originalName} is not a supported image.`);
    }
  }
  try {
    const images = await addExpenseImages({
      expenseId,
      images: prepared,
      principal: access.principal,
      request,
    });
    if (!images) return errorResponse("The active expense was not found.", 404);
    return Response.json({ images }, { status: 201 });
  } catch (error) {
    console.error("Unable to save expense attachments:", error);
    return errorResponse("Unable to save the expense attachments.", 500);
  }
}
