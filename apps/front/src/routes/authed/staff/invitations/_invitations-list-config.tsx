import {
	IconCircleCheck,
	IconCircleDashed,
	IconCircleX,
	IconClock,
	IconShieldLock,
} from '@tabler/icons-react';
import type { ReactNode } from 'react';
import type { FilterCounts } from '~/components/list/filter-menu';
import type { ListFilter } from '~/components/list/list-types';
import { StatusPill } from '~/components/ui/product-page';
import { buildCsv } from '~/utils/csv';
import { downloadFile, formatExportDateStamp } from '~/utils/download-file';
import { formatShortDate } from '~/utils/format-time';

import type { StaffInvitationListCounts } from '@org/client-ts/models/index';
import { resolveSupportedLanguage } from '@org/shared-ts/lib/i18n/shared';

import { invitationColumns } from './_invitations-list-columns';
import {
	getInvitationStatusLabelKey,
	invitationStatusTone,
	type StaffInvitationRow,
} from './list-helpers';

type Translate = (key: string, options?: Record<string, unknown>) => string;

const DASH = '—';

const STATUS_ICON_TONE = {
	pending: { Icon: IconClock, tone: 'text-[var(--publy-chip-pending-text)]' },
	accepted: {
		Icon: IconCircleCheck,
		tone: 'text-[var(--publy-chip-active-text)]',
	},
	expired: { Icon: IconClock, tone: 'text-muted-foreground' },
	revoked: {
		Icon: IconCircleX,
		tone: 'text-[var(--publy-chip-suspended-text)]',
	},
} as const;

const invitationStatusIcon = (status: string): ReactNode => {
	const entry = STATUS_ICON_TONE[status as keyof typeof STATUS_ICON_TONE];
	if (!entry) {
		return null;
	}
	const Icon = entry.Icon;
	return <Icon className={`size-4 shrink-0 ${entry.tone}`} />;
};

export const DEFAULT_INVITATION_COLUMNS = [
	'email',
	'status',
	'role',
	'invitedBy',
	'createdAt',
	'expiresAt',
] as const;

export type InvitationRoleChoice = { id: string; name: string; count: number };

/** The API's whole-collection role facet as filter choices (null = not known). */
export const toInvitationRoleChoices = (
	roleCounts:
		| readonly {
				roleId?: string | null;
				name?: string | null;
				count?: number | null;
		  }[]
		| null
		| undefined,
): InvitationRoleChoice[] | null =>
	roleCounts === undefined || roleCounts === null
		? null
		: roleCounts.map((role) => ({
				id: role.roleId ?? '',
				name: role.name ?? '',
				count: role.count ?? 0,
			}));

/** id -> name from the latched facet and the full roles list. */
export const buildRoleNames = (
	...sources: (readonly { id?: string | null; name?: string | null }[] | null)[]
): Map<string, string> =>
	new Map<string, string>(
		sources.flatMap((source) =>
			(source ?? []).flatMap((role) =>
				role.id ? [[role.id, role.name ?? ''] as const] : [],
			),
		),
	);

/** Filter-menu counts: statuses from the team counter, roles from the facet. */
export const buildInvitationListCounts = (
	statusCounts: StaffInvitationListCounts | null | undefined,
	roleChoices: readonly InvitationRoleChoice[] | null,
): FilterCounts => {
	const counts: FilterCounts = {
		status: {
			pending: statusCounts?.pending ?? null,
			accepted: statusCounts?.accepted ?? null,
			expired: statusCounts?.expired ?? null,
			revoked: statusCounts?.revoked ?? null,
		},
	};
	if (roleChoices !== null) {
		counts.role = Object.fromEntries(
			roleChoices.map((role) => [role.id, role.count]),
		);
	}
	return counts;
};

export const buildInvitationFilters = (
	t: Translate,
	selectedRoles: readonly string[] = [],
	roles: readonly InvitationRoleChoice[] | null = null,
	knownNames: ReadonlyMap<string, string> = new Map(),
	namesSettled = false,
): ListFilter<StaffInvitationRow>[] => {
	// Choices come from the API's whole-collection role counts (values are role
	// ids, labels the names), so a role absent from the loaded page still
	// appears; a role picked in the URL always stays.
	const choices: { value: string; label: string; count: number | null }[] = (
		roles ?? []
	).map((role) => ({ value: role.id, label: role.name, count: role.count }));
	for (const id of selectedRoles) {
		if (id.length > 0 && !choices.some((choice) => choice.value === id)) {
			// Its name; « loading » only until the roles list has settled.
			choices.unshift({
				value: id,
				label:
					knownNames.get(id) ?? t(namesSettled ? 'unknown-role' : 'loading'),
				count: null,
			});
		}
	}

	return [
		{
			key: 'status',
			label: t('list-statuses'),
			icon: IconCircleDashed,
			panel: true,
			choices: ['pending', 'accepted', 'expired', 'revoked'].map((status) => ({
				value: status,
				label: t(`list-invitation-status-${status}`),
				icon: invitationStatusIcon(status),
			})),
			valueOf: (row) => row.status,
		},
		...(choices.length > 0
			? [
					{
						key: 'role',
						label: t('roles'),
						icon: IconShieldLock,
						panel: true,
						choices,
						valueOf: (row: StaffInvitationRow) => row.roleNames,
						// The API filters by role id across every page; rows carry
						// names, so the page must not re-filter them.
						serverSide: true,
					} satisfies ListFilter<StaffInvitationRow>,
				]
			: []),
	];
};

export const buildInvitationTotals =
	(t: Translate, counts: StaffInvitationListCounts | null | undefined) =>
	(): Map<string, string> => {
		const totals = new Map<string, string>();
		totals.set(
			'email',
			t('list-total-invitations', { count: counts?.total ?? 0 }),
		);
		totals.set(
			'status',
			t('list-total-invitation-statuses', {
				pending: counts?.pending ?? 0,
				accepted: counts?.accepted ?? 0,
				expired: counts?.expired ?? 0,
				revoked: counts?.revoked ?? 0,
			}),
		);
		for (const id of [
			'role',
			'invitedBy',
			'createdAt',
			'expiresAt',
			'acceptedAt',
		]) {
			totals.set(id, '—');
		}
		return totals;
	};

export const buildInvitationMobileCard =
	(t: Translate, locale: string) => (row: StaffInvitationRow) => ({
		badges: (
			<StatusPill tone={invitationStatusTone(row.status)}>
				{t(getInvitationStatusLabelKey(row.status))}
			</StatusPill>
		),
		end: row.createdAt ? formatShortDate(row.createdAt, locale) : DASH,
		title: row.email,
		sub: row.roleName || t('unknown-role'),
		foot: [t('invited-by'), row.invitedByName || t('unknown-inviter')] as [
			string,
			string,
		],
	});

export const exportInvitationRows = (
	rows: StaffInvitationRow[],
	t: Translate,
	locale: string,
): void => {
	const columns = invitationColumns(t, locale);
	const csv = buildCsv(
		[
			columns.map((column) => column.header),
			...rows.map((row) =>
				columns.map((column) => {
					const value = column.value?.(row) ?? '';
					return value === null ? '' : String(value);
				}),
			),
		],
		resolveSupportedLanguage(locale),
	);
	downloadFile({
		data: csv,
		fileName: `staff-invitations-${formatExportDateStamp(new Date())}.csv`,
		mimeType: 'text/csv;charset=utf-8',
	});
};
