import sharp from "sharp";
import { z } from "zod";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { createCustomerFeedback } from "@/lib/feedback-store";
import { notifyAdminPermission, isCustomerSuspended } from "@/lib/admin-store";

const feedbackSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  category: z.enum(["bug", "idea", "account", "spending", "other"]),
  message: z.string().trim().min(5).max(3000),
  sessionId: z.uuid().optional(),
});

export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return Response.json({ error: "Sign in to send feedback." }, { status: 401 });
  if (await isCustomerSuspended(session.user.id)) {
    return Response.json({ error: "This account is suspended. Contact Morrow support." }, { status: 403 });
  }
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > 5 * 1024 * 1024 + 16_384) {
    return Response.json({ error: "The feedback attachment is too large." }, { status: 413 });
  }
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return Response.json({ error: "The feedback form could not be read." }, { status: 400 });
  }
  const parsed = feedbackSchema.safeParse({
    rating: formData.get("rating"),
    category: formData.get("category"),
    message: formData.get("message"),
    sessionId: formData.get("sessionId") || undefined,
  });
  if (!parsed.success) return Response.json({ error: "Check the rating, category, and feedback message." }, { status: 400 });

  let screenshot: { contentType: string; bytes: Buffer } | null = null;
  const file = formData.get("screenshot");
  if (file instanceof File && file.size > 0) {
    if (file.size > 5 * 1024 * 1024 || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      return Response.json({ error: "Screenshots must be JPG, PNG, or WEBP and no larger than 5 MB." }, { status: 400 });
    }
    try {
      const input = Buffer.from(await file.arrayBuffer());
      const metadata = await sharp(input, { limitInputPixels: 24_000_000 }).metadata();
      if (!metadata.format || !["jpeg", "png", "webp"].includes(metadata.format)) {
        return Response.json({ error: "The screenshot content is not a supported image." }, { status: 400 });
      }
      const bytes = await sharp(input)
        .rotate()
        .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 80 })
        .toBuffer();
      if (bytes.byteLength > 5 * 1024 * 1024) {
        return Response.json({ error: "The optimized screenshot exceeds the 5 MB limit." }, { status: 400 });
      }
      screenshot = { contentType: "image/webp", bytes };
    } catch (error) {
      console.error("Unable to process customer feedback screenshot:", error);
      return Response.json({ error: "The screenshot could not be processed." }, { status: 400 });
    }
  } else if (file instanceof File && file.size === 0) {
    return Response.json({ error: "The selected screenshot is empty." }, { status: 400 });
  }

  try {
    const feedbackId = await createCustomerFeedback({
      userId: session.user.id,
      sessionId: parsed.data.sessionId ?? null,
      rating: parsed.data.rating,
      category: parsed.data.category,
      message: parsed.data.message,
      screenshot,
    });
    try {
      await notifyAdminPermission("feedback.read", "feedback.submitted", { feedbackId });
    } catch (error) {
      console.error("Feedback was stored but admin notification delivery failed:", error);
    }
    return Response.json({ ok: true, feedbackId }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message.includes("session")) {
      return Response.json({ error: error.message }, { status: 400 });
    }
    console.error("Unable to save customer feedback:", error);
    return Response.json({ error: "Unable to submit your feedback." }, { status: 500 });
  }
}
