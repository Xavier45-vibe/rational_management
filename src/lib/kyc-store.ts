import "server-only";
import { authDatabase } from "@/lib/auth";
import {
  emptyKycProfile,
  type AdminKycUser,
  type KycDocument,
  type KycDocumentType,
  type KycProfile,
  type KycReviewStatus,
} from "@/lib/kyc";

type KycRow = {
  legal_name: string;
  date_of_birth: string;
  phone: string;
  address: string;
  status: KycProfile["status"];
  review_note: string;
  submitted_at: string | null;
  reviewed_at: string | null;
};

type KycDocumentRow = {
  id: string;
  user_id: string;
  document_type: KycDocumentType;
  original_filename: string;
  content_type: string;
  size_bytes: number;
  object_key: string;
  created_at: string;
};

type KycStoredDocument = KycDocument & {
  userId: string;
  objectKey: string;
  contentType: string;
};

function mapProfile(row: KycRow | undefined): KycProfile {
  if (!row) return emptyKycProfile;
  return {
    legalName: row.legal_name,
    dateOfBirth: row.date_of_birth,
    phone: row.phone,
    address: row.address,
    status: row.status,
    reviewNote: row.review_note,
    submittedAt: row.submitted_at,
    reviewedAt: row.reviewed_at,
    documents: [],
  };
}

function mapDocument(row: KycDocumentRow): KycDocument {
  return {
    id: row.id,
    type: row.document_type,
    filename: row.original_filename,
    sizeBytes: row.size_bytes,
    uploadedAt: row.created_at,
  };
}

function mapStoredDocument(row: KycDocumentRow): KycStoredDocument {
  return {
    ...mapDocument(row),
    userId: row.user_id,
    objectKey: row.object_key,
    contentType: row.content_type,
  };
}

export async function getKycDocuments(userId: string): Promise<KycDocument[]> {
  const result = await authDatabase.query<KycDocumentRow>(
    `SELECT id, user_id, document_type, original_filename, content_type, size_bytes,
            object_key, created_at::text AS created_at
     FROM morrow_compliance.kyc_documents
     WHERE user_id = $1
     ORDER BY created_at DESC`,
    [userId],
  );
  return result.rows.map(mapDocument);
}

export async function getKycProfile(userId: string): Promise<KycProfile> {
  const result = await authDatabase.query<KycRow>(
    `SELECT legal_name, to_char(date_of_birth, 'YYYY-MM-DD') AS date_of_birth,
            phone, address, status, review_note,
            submitted_at::text AS submitted_at, reviewed_at::text AS reviewed_at
     FROM morrow_compliance.user_kyc WHERE user_id = $1`,
    [userId],
  );
  const documents = await getKycDocuments(userId);
  return { ...mapProfile(result.rows[0]), documents };
}

export async function submitKycProfile(
  userId: string,
  profile: Pick<KycProfile, "legalName" | "dateOfBirth" | "phone" | "address">,
): Promise<void> {
  await authDatabase.query(
    `INSERT INTO morrow_compliance.user_kyc
       (user_id, legal_name, date_of_birth, phone, address, status, review_note, submitted_at, reviewed_at, updated_at)
     VALUES ($1, $2, $3::date, $4, $5, 'pending', '', now(), NULL, now())
     ON CONFLICT (user_id)
     DO UPDATE SET legal_name = EXCLUDED.legal_name,
                   date_of_birth = EXCLUDED.date_of_birth,
                   phone = EXCLUDED.phone,
                   address = EXCLUDED.address,
                   status = 'pending',
                   review_note = '',
                   submitted_at = now(),
                   reviewed_at = NULL,
                   updated_at = now()`,
    [userId, profile.legalName.trim(), profile.dateOfBirth, profile.phone.trim(), profile.address.trim()],
  );
}

export async function getAdminKycUsers(): Promise<AdminKycUser[]> {
  const result = await authDatabase.query<KycRow & {
    user_id: string;
    name: string;
    email: string;
  }>(
    `SELECT u.id AS user_id, u.name, u.email,
            k.legal_name, to_char(k.date_of_birth, 'YYYY-MM-DD') AS date_of_birth,
            k.phone, k.address, k.status, k.review_note,
            k.submitted_at::text AS submitted_at, k.reviewed_at::text AS reviewed_at
     FROM morrow_auth."user" u
     LEFT JOIN morrow_compliance.user_kyc k ON k.user_id = u.id
     ORDER BY k.submitted_at DESC NULLS LAST, u."createdAt" DESC`,
  );
  const userIds = result.rows.map((row) => row.user_id);
  const documentResult = userIds.length
    ? await authDatabase.query<KycDocumentRow>(
      `SELECT id, user_id, document_type, original_filename, content_type, size_bytes,
              object_key, created_at::text AS created_at
       FROM morrow_compliance.kyc_documents
       WHERE user_id = ANY($1::text[])
       ORDER BY created_at DESC`,
      [userIds],
    )
    : { rows: [] as KycDocumentRow[] };
  const documentsByUser = new Map<string, KycDocument[]>();
  for (const row of documentResult.rows) {
    const documents = documentsByUser.get(row.user_id) ?? [];
    documents.push(mapDocument(row));
    documentsByUser.set(row.user_id, documents);
  }

  return result.rows.map((row) => ({
    userId: row.user_id,
    name: row.name,
    email: row.email,
    ...mapProfile(row.status ? row : undefined),
    documents: documentsByUser.get(row.user_id) ?? [],
  }));
}

export async function getKycStoredDocument(id: string): Promise<KycStoredDocument | null> {
  const result = await authDatabase.query<KycDocumentRow>(
    `SELECT id, user_id, document_type, original_filename, content_type, size_bytes,
            object_key, created_at::text AS created_at
     FROM morrow_compliance.kyc_documents
     WHERE id = $1`,
    [id],
  );
  return result.rows[0] ? mapStoredDocument(result.rows[0]) : null;
}

export async function removeKycDocument(id: string): Promise<boolean> {
  const client = await authDatabase.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query<{ user_id: string }>(
      `DELETE FROM morrow_compliance.kyc_documents
       WHERE id = $1
       RETURNING user_id`,
      [id],
    );
    const userId = result.rows[0]?.user_id;
    if (!userId) {
      await client.query("ROLLBACK");
      return false;
    }
    await client.query(
      `UPDATE morrow_compliance.user_kyc
       SET status = 'pending',
           review_note = 'A KYC document was removed. Please upload a replacement and resubmit.',
           reviewed_at = NULL,
           updated_at = now()
       WHERE user_id = $1`,
      [userId],
    );
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function reviewKycProfile(
  userId: string,
  status: KycReviewStatus,
  reviewNote: string,
): Promise<boolean> {
  const result = await authDatabase.query(
    `UPDATE morrow_compliance.user_kyc
     SET status = $2, review_note = $3, reviewed_at = now(), updated_at = now()
     WHERE user_id = $1`,
    [userId, status, reviewNote.trim()],
  );
  return (result.rowCount ?? 0) > 0;
}
