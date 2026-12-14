import { z } from "zod";
import { authorizeAdmin, isAdminMember } from "@/lib/admin";
import { errorResponse, readValidatedJson } from "@/lib/admin-api";
import { sendAdminInvitationEmail } from "@/lib/auth";
import {
  createAdminInvitation,
  hasPendingAdminInvitation,
  listAdminOperators,
  listAdminRoles,
  listPendingAdminInvitations,
  revokeAdminInvitation,
} from "@/lib/admin-store";

const inviteSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.email().max(254),
  roleId: z.string().regex(/^[a-z0-9_]{1,48}$/),
});

export async function GET(request: Request) {
  const access = await authorizeAdmin(request, "admin.operators.read");
  if (access.response) return access.response;
  const [operators, invitations] = await Promise.all([
    listAdminOperators(),
    listPendingAdminInvitations(),
  ]);
  return Response.json({ operators, invitations });
}

export async function POST(request: Request) {
  const access = await authorizeAdmin(request, "admin.operators.invite");
  if (access.response) return access.response;
  const body = await readValidatedJson(request, inviteSchema);
  if (!body.ok) return body.response;
  const email = body.data.email.trim().toLowerCase();
  if (await isAdminMember(email)) return errorResponse("This account already has admin access.", 409);
  if (await hasPendingAdminInvitation(email)) return errorResponse("An invitation is already pending for this email.", 409);
  const role = (await listAdminRoles()).find((candidate) => candidate.id === body.data.roleId);
  if (!role) return errorResponse("The selected role does not exist.", 400);
  if (!process.env.SMTP_URL || !process.env.EMAIL_FROM) {
    return errorResponse("Admin invitations require SMTP_URL and EMAIL_FROM to be configured.", 503);
  }

  let invitation: Awaited<ReturnType<typeof createAdminInvitation>> | undefined;
  try {
    invitation = await createAdminInvitation({
      email,
      displayName: body.data.name,
      roleId: role.id,
      principal: access.principal,
      request,
    });
    const invitationUrl = new URL(
      `/admin/sign-up?invite=${encodeURIComponent(invitation.token)}`,
      request.url,
    ).toString();
    await sendAdminInvitationEmail({
      to: email,
      name: body.data.name,
      role: role.name,
      invitationUrl,
    });
    return Response.json(
      { invitationSent: true, email, role: role.name, expiresAt: invitation.expiresAt.toISOString() },
      { status: 201 },
    );
  } catch (error) {
    if (invitation) await revokeAdminInvitation(invitation.id);
    console.error("Unable to deliver admin invitation:", error);
    return errorResponse("The invitation could not be delivered. Check SMTP configuration and try again.", 503);
  }
}
