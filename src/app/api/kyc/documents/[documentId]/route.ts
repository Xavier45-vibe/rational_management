import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { isAdminEmail } from "@/lib/admin";
import {
  getKycStoredDocument,
  removeKycDocument,
} from "@/lib/kyc-store";
import {
  deleteKycObject,
  downloadKycObject,
  KycStorageConfigurationError,
} from "@/lib/kyc-storage";

type RouteContext = { params: Promise<{ documentId: string }> };

function isDocumentId(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function extensionFor(contentType: string): string {
  if (contentType === "application/pdf") return "pdf";
  if (contentType === "image/jpeg") return "jpg";
  return "png";
}

export async function GET(_request: Request, { params }: RouteContext) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return Response.json({ error: "Sign in to download this document." }, { status: 401 });
  }
  const { documentId } = await params;
  if (!isDocumentId(documentId)) {
    return Response.json({ error: "Document not found." }, { status: 404 });
  }

  try {
    const document = await getKycStoredDocument(documentId);
    if (!document) return Response.json({ error: "Document not found." }, { status: 404 });
    if (document.userId !== session.user.id && !isAdminEmail(session.user.email)) {
      return Response.json({ error: "You cannot access this document." }, { status: 403 });
    }

    const body = await downloadKycObject(document.objectKey);
    return new Response(body, {
      headers: {
        "Content-Type": document.contentType,
        "Content-Disposition": `attachment; filename="document-${document.id.slice(0, 8)}.${extensionFor(document.contentType)}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch (error) {
    if (error instanceof KycStorageConfigurationError) {
      return Response.json({ error: "Private document storage is not configured." }, { status: 503 });
    }
    console.error("Unable to download a KYC document.", error instanceof Error ? error.name : "UnknownError");
    return Response.json({ error: "Unable to download this document." }, { status: 500 });
  }
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return Response.json({ error: "Sign in to delete this document." }, { status: 401 });
  }
  const { documentId } = await params;
  if (!isDocumentId(documentId)) {
    return Response.json({ error: "Document not found." }, { status: 404 });
  }

  try {
    const document = await getKycStoredDocument(documentId);
    if (!document) return Response.json({ error: "Document not found." }, { status: 404 });
    if (document.userId !== session.user.id && !isAdminEmail(session.user.email)) {
      return Response.json({ error: "You cannot delete this document." }, { status: 403 });
    }

    await deleteKycObject(document.objectKey);
    const removed = await removeKycDocument(document.id);
    if (!removed) return Response.json({ error: "This document was already removed." }, { status: 404 });
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof KycStorageConfigurationError) {
      return Response.json({ error: "Private document storage is not configured." }, { status: 503 });
    }
    console.error("Unable to delete a KYC document.", error instanceof Error ? error.name : "UnknownError");
    return Response.json({ error: "Unable to delete this document." }, { status: 500 });
  }
}
