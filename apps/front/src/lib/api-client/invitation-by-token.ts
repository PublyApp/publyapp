import type { createClient } from './client-manager';

/**
 * The anonymous invitation routes put the token in the same path segment as the tenant
 * routes' `{invitationId}`, so the generated client has one builder for both and names it
 * after the id. This keeps the call site readable; the URL on the wire is unchanged.
 */
export const invitationByToken = (
	client: ReturnType<typeof createClient>,
	token: string,
) => client.invitations.byInvitationId(token);
