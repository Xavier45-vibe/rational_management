"use client";

import { useState } from "react";
import { kycDocumentLabels, type KycDocument } from "@/lib/kyc";

function formatFileSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function KycDocuments({
  documents,
  storageConfigured,
  onRemoved,
}: {
  documents: KycDocument[];
  storageConfigured: boolean;
  onRemoved: (documentId: string) => void;
}) {
  const [busyDocumentId, setBusyDocumentId] = useState("");
  const [error, setError] = useState("");

  if (!documents.length) return null;

  async function remove(document: KycDocument) {
    if (!window.confirm(`Permanently delete "${document.filename}"?`)) return;
    setBusyDocumentId(document.id);
    setError("");
    try {
      const response = await fetch(`/api/kyc/documents/${document.id}`, { method: "DELETE" });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || `The server returned ${response.status}.`);
      onRemoved(document.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to delete this file.");
    } finally {
      setBusyDocumentId("");
    }
  }

  return (
    <section className="kyc-documents" aria-labelledby="kyc-documents-title">
      <div className="section-heading">
        <div><span className="section-kicker">EXISTING RECORDS</span><h2 id="kyc-documents-title">Previously stored documents</h2></div>
      </div>
      <p className="kyc-documents-note">New document uploads are no longer available. Existing private files remain accessible to you and authorized administrators.</p>
      <div className="kyc-document-grid">
        {documents.map((document) => (
          <article className="kyc-document-card" key={document.id}>
            <div className="kyc-document-heading">
              <div><strong>{kycDocumentLabels[document.type]}</strong><span>{formatFileSize(document.sizeBytes)} · {document.filename}</span></div>
            </div>
            {storageConfigured ? (
              <div className="kyc-document-file">
                <a href={`/api/kyc/documents/${document.id}`} className="kyc-document-download">
                  <span>Download file</span>
                </a>
                <button
                  type="button"
                  className="secondary-button"
                  disabled={Boolean(busyDocumentId)}
                  onClick={() => remove(document)}
                >
                  {busyDocumentId === document.id ? "Deleting…" : "Delete"}
                </button>
              </div>
            ) : (
              <p className="kyc-document-error">Private storage is not configured. Contact an administrator to access or delete this file.</p>
            )}
          </article>
        ))}
      </div>
      {error && <p className="kyc-document-error" role="alert">{error}</p>}
    </section>
  );
}
