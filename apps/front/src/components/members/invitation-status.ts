import type { StatusPillTone } from '~/lib/status-presentation';

export const KNOWN_INVITATION_STATUSES = [
	'pending',
	'accepted',
	'expired',
	'revoked',
] as const;

export type KnownInvitationStatus = (typeof KNOWN_INVITATION_STATUSES)[number];
export type InvitationDisplayStatus = KnownInvitationStatus | 'unknown';

const KNOWN_INVITATION_STATUS_SET = new Set<string>(KNOWN_INVITATION_STATUSES);

export const toSnakeLower = (value: string): string => {
	return value
		.replace(/([a-z0-9])([A-Z])/g, '$1_$2')
		.replace(/[\s-]+/g, '_')
		.toLowerCase();
};

export const isKnownInvitationStatus = (
	value: string,
): value is KnownInvitationStatus => KNOWN_INVITATION_STATUS_SET.has(value);

export const normalizeInvitationStatus = (
	value: string | null | undefined,
): InvitationDisplayStatus => {
	const normalized = value ? toSnakeLower(value) : undefined;
	if (normalized && isKnownInvitationStatus(normalized)) {
		return normalized;
	}
	return 'unknown';
};

/** Resolves the label against the real `pending` / `accepted` / `expired` /
 * `revoked` / `status-unknown` keys of the locale bundle (the staff list
 * helper capitalizes the raw token instead of translating it). */
export const formatTenantInvitationStatusLabel = (
	status: InvitationDisplayStatus,
	t: (key: string) => string,
): string => (status === 'unknown' ? t('status-unknown') : t(status));

/**
 * Tenant-side invitation tone. It used to live in the shared `statusPillTone`
 * map; it is now owned here. Do not confuse it with the staff invitation
 * list's `invitationStatusTone` (`staff/invitations/list-helpers.ts`), whose
 * expired/revoked tone is neutral; this one keeps danger.
 */
export const tenantInvitationStatusTone = (
	status: InvitationDisplayStatus,
): StatusPillTone => {
	if (status === 'accepted') {
		return 'success';
	}
	if (status === 'pending') {
		return 'warning';
	}
	if (status === 'expired' || status === 'revoked') {
		return 'danger';
	}
	return 'neutral';
};
