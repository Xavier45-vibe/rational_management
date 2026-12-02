import "server-only";
import { authDatabase } from "@/lib/auth";
import {
  emptyKycProfile,
  type AdminKycUser,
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
  };
}

export async function getKycProfile(userId: string): Promise<KycProfile> {
  const result = await authDatabase.query<KycRow>(
    `SELECT legal_name, to_char(date_of_birth, 'YYYY-MM-DD') AS date_of_birth,
            phone, address, status, review_note,
            submitted_at::text AS submitted_at, reviewed_at::text AS reviewed_at
     FROM morrow_compliance.user_kyc WHERE user_id = $1`,
    [userId],
  );
  return mapProfile(result.rows[0]);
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
  return result.rows.map((row) => ({
    userId: row.user_id,
    name: row.name,
    email: row.email,
    ...mapProfile(row.status ? row : undefined),
  }));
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
