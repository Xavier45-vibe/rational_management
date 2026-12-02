import { headers } from "next/headers";
import { auth } from "@/lib/auth";

export async function POST() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return Response.json({ error: "Sign in to manage KYC documents." }, { status: 401 });
  }

  return Response.json(
    { error: "New KYC document uploads are no longer available." },
    { status: 410 },
  );
}
