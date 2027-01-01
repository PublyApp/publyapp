import {
	type InvitationDisplayStatus,
	isKnownInvitationStatus,
	type KnownInvitationStatus,
	normalizeInvitationStatus,
	toSnakeLower,
} from '~/components/members/invitation-status';
import {
	parseTableSearchParams,
	serializeTableSearchParams,
	type TableSearchParamInput,
	type TableSearchParams,
	type TableSearchWireParams,
} from '~/lib/url-state/table-search-params';

import type { InvitationListItem } from '@org/client-ts/models/index';

export type InvitationListSearchParams = TableSearchParams & {
	status?: string;
	role?: string;
};

export type InvitationListSearchParamInput = TableSearchParamInput & {
	status?: unknown;
	role?: unknown;
};

const normalizeString = (value: unknown): string | undefined => {
	if (typeof value !== 'string') {
		return undefined;
	}

	const trimmed = value.trim();
	if (trimmed.length > 0) {
		return trimmed;
	}
	return undefined;
};

export type StaffInvitationRow = {
	id: string;
	email: string;
	roleName: string;
	/** One entry per role (a role name may itself contain a comma). */
	roleNames: string[];
	invitedByName: string;
	status: InvitationDisplayStatus;
	acceptedAt: Date | null;
	createdAt: Date | null;
	expiresAt: Date | null;
	/** The API's answers for this viewer (cancel; re-send or read the link). */
	canRevoke: boolean;
	canSend: boolean;
};

export const toStaffInvitationRows = (
	items: InvitationListItem[] | null | undefined,
): StaffInvitationRow[] => {
	const rows: StaffInvitationRow[] = [];

	for (const item of items ?? []) {
		if (typeof item.id !== 'string' || item.id.length === 0) {
			continue;
		}

		rows.push({
			id: item.id,
			email: item.email ?? '',
			roleName: item.roleName?.trim() ?? '',
			roleNames: (item.roleNames ?? []).flatMap((name) => {
				const trimmed = name.trim();
				return trimmed.length > 0 ? [trimmed] : [];
			}),
			invitedByName: item.invitedByName?.trim() ?? '',
			status: normalizeInvitationStatus(item.status),
			acceptedAt: item.acceptedAt ?? null,
			createdAt: item.createdAt ?? null,
			expiresAt: item.expiresAt ?? null,
			canRevoke: item.canRevoke === true,
			canSend: item.canSend === true,
		});
	}

	return rows;
};

export const parseInvitationStatusFilter = (
	value: unknown,
): KnownInvitationStatus[] => {
	const normalized = normalizeString(value);
	if (!normalized) {
		return [];
	}

	const seen = new Set<KnownInvitationStatus>();
	const statuses: KnownInvitationStatus[] = [];

	for (const part of normalized.split(',')) {
		const candidate = toSnakeLower(part.trim());
		if (!isKnownInvitationStatus(candidate)) {
			continue;
		}

		const status = candidate;
		if (seen.has(status)) {
			continue;
		}

		seen.add(status);
		statuses.push(status);
	}

	return statuses;
};

export const serializeInvitationStatusFilter = (
	statuses: KnownInvitationStatus[],
): string | undefined => {
	if (statuses.length > 0) {
		return statuses.join(',');
	}
	return undefined;
};

export const parseInvitationRoleFilter = (value: unknown): string[] => {
	const normalized = normalizeString(value);
	if (!normalized) {
		return [];
	}
	const seen = new Set<string>();
	const roles: string[] = [];
	for (const part of normalized.split(',')) {
		const name = part.trim();
		if (name.length === 0 || seen.has(name)) {
			continue;
		}
		seen.add(name);
		roles.push(name);
	}
	return roles;
};

export const serializeInvitationRoleFilter = (
	roles: readonly string[],
): string | undefined => {
	const seen = new Set<string>();
	const unique: string[] = [];
	for (const name of roles) {
		const trimmed = name.trim();
		if (trimmed.length === 0 || seen.has(trimmed)) {
			continue;
		}
		seen.add(trimmed);
		unique.push(trimmed);
	}
	return unique.length > 0 ? unique.join(',') : undefined;
};

export const parseInvitationListSearchParams = (
	search: InvitationListSearchParamInput,
): InvitationListSearchParams => {
	const base = parseTableSearchParams(search);
	const status = serializeInvitationStatusFilter(
		parseInvitationStatusFilter(search.status),
	);
	const role = serializeInvitationRoleFilter(
		parseInvitationRoleFilter(search.role),
	);

	return {
		...base,
		status: status || undefined,
		role: role || undefined,
	};
};

export type InvitationListWireParams = {
	status?: string;
	role?: string;
} & TableSearchWireParams;

export const serializeInvitationListSearchParams = (
	params: InvitationListSearchParams,
): InvitationListWireParams => {
	const next = serializeTableSearchParams(params);
	const status = serializeInvitationStatusFilter(
		parseInvitationStatusFilter(params.status),
	);
	const role = serializeInvitationRoleFilter(
		parseInvitationRoleFilter(params.role),
	);

	return {
		...next,
		status: status || undefined,
		role: role || undefined,
	};
};

const INVITATION_STATUS_LABEL_KEYS = {
	pending: 'staff-invitations:invitation-status-pending',
	accepted: 'staff-invitations:invitation-status-accepted',
	expired: 'staff-invitations:invitation-status-expired',
	revoked: 'staff-invitations:invitation-status-revoked',
	unknown: 'unknown',
} satisfies Record<InvitationDisplayStatus, string>;

/** The prototype's chip tones: pending amber, accepted emerald, expired and
 * revoked neutral (a lapsed invitation is not a failure). The tenant-side
 * `tenantInvitationStatusTone` (`components/members/invitation-status.ts`)
 * deliberately keeps danger for expired/revoked. */
export const invitationStatusTone = (
	status: InvitationDisplayStatus,
): 'warning' | 'success' | 'neutral' => {
	if (status === 'pending') {
		return 'warning';
	}
	if (status === 'accepted') {
		return 'success';
	}
	return 'neutral';
};

/** Translation key for an invitation status, for callers that render through
 * `t()` instead of the untranslated `formatInvitationStatusLabel`. */
export const getInvitationStatusLabelKey = (
	status: InvitationDisplayStatus,
): string => INVITATION_STATUS_LABEL_KEYS[status];
