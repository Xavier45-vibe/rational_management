export type KycStatus = "not_started" | "pending" | "approved" | "rejected";
export type KycReviewStatus = Exclude<KycStatus, "not_started">;
export const kycDocumentTypes = ["receipt", "invoice", "proof_of_payment"] as const;
export type KycDocumentType = (typeof kycDocumentTypes)[number];

export type KycDocument = {
  id: string;
  type: KycDocumentType;
  filename: string;
  sizeBytes: number;
  uploadedAt: string;
};

export type KycProfile = {
  legalName: string;
  dateOfBirth: string;
  phone: string;
  address: string;
  status: KycStatus;
  reviewNote: string;
  submittedAt: string | null;
  reviewedAt: string | null;
  documents: KycDocument[];
};

export type AdminKycUser = KycProfile & {
  userId: string;
  name: string;
  email: string;
};

export const kycDocumentLabels: Record<KycDocumentType, string> = {
  receipt: "Receipts",
  invoice: "Invoices",
  proof_of_payment: "Proof of payment",
};

export const emptyKycProfile: KycProfile = {
  legalName: "",
  dateOfBirth: "",
  phone: "",
  address: "",
  status: "not_started",
  reviewNote: "",
  submittedAt: null,
  reviewedAt: null,
  documents: [],
};

export function isKycSubmission(value: unknown): value is Pick<KycProfile, "legalName" | "dateOfBirth" | "phone" | "address"> {
  if (!value || typeof value !== "object") return false;
  const submission = value as Record<string, unknown>;
  const date = typeof submission.dateOfBirth === "string"
    ? new Date(`${submission.dateOfBirth}T00:00:00.000Z`)
    : null;
  const phoneDigits = typeof submission.phone === "string"
    ? submission.phone.replace(/\D/g, "").length
    : 0;
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  return (
    typeof submission.legalName === "string" &&
    submission.legalName.trim().length > 0 &&
    submission.legalName.trim().length <= 120 &&
    typeof submission.dateOfBirth === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(submission.dateOfBirth) &&
    date !== null &&
    Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === submission.dateOfBirth &&
    date <= today &&
    typeof submission.phone === "string" &&
    /^\+?[\d\s().-]{7,24}$/.test(submission.phone.trim()) &&
    phoneDigits >= 7 &&
    phoneDigits <= 15 &&
    typeof submission.address === "string" &&
    submission.address.trim().length >= 5 &&
    submission.address.trim().length <= 300
  );
}

export function isKycReview(value: unknown): value is { userId: string; status: KycReviewStatus; reviewNote: string } {
  if (!value || typeof value !== "object") return false;
  const review = value as Record<string, unknown>;
  return (
    typeof review.userId === "string" &&
    review.userId.length > 0 &&
    (review.status === "pending" || review.status === "approved" || review.status === "rejected") &&
    typeof review.reviewNote === "string" &&
    review.reviewNote.length <= 500
  );
}
