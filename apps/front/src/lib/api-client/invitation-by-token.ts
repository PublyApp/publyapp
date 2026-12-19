import type { createClient } from './client-manager';

/** The anonymous routes put the token where the tenant routes put `{invitationId}`, so the
 * generated client names the one shared builder after the id; the URL is unchanged. */
export const invitationByToken = (
	client: ReturnType<typeof createClient>,
	token: string,
) => client.invitations.byInvitationId(token);
