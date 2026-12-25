import { router } from 'react-query-kit';
import type { EntityCrumbQuery } from '~/lib/navigation/breadcrumbs';
import { toListQueryParameters } from '~/lib/query/list-query-parameters';
import type { SortOrder } from '~/lib/url-state/table-search-params';
import { getBrowserTimeZone } from '~/utils/format-time';

import type {
	AuditLogDetail,
	AuditLogListItem,
	FindAuditLogsResponse,
	GetAuditLogActionsResponse,
} from '@org/client-ts/models/index';
import type { SupportedLanguage } from '@org/shared-ts/lib/i18n/shared';

import { staff } from './kit';

export type StaffAuditLogsQueryVariables = {
	q?: string;
	/** Narrows to the events with no actor: the « (unknown) » actor facet. */
	unknownActor?: boolean;
	actions?: string[];
	startDate?: string;
	endDate?: string;
	/** Viewer's IANA zone: the dates and the « today » / « 30 days » figures are
	 * their local days. Part of the query key, so a zone change refetches. */
	timeZone?: string;
	sortId?: string;
	sortOrder?: SortOrder;
	cursor?: string;
	size?: number;
};

export type StaffAuditLogDetailsQueryVariables = {
	logId: string;
};

export type StaffAuditLogExportFormat = 'csv' | 'json';

export type StaffAuditLogExportInput = {
	format: StaffAuditLogExportFormat;
	/** The viewer's language: French gets `;` between CSV columns. */
	language: SupportedLanguage;
	q?: string;
	/** Narrows to the events with no actor: the « (unknown) » actor facet. */
	unknownActor?: boolean;
	actions?: string[];
	startDate?: string;
	endDate?: string;
};

export type StaffAuditLogRow = {
	id: string;
	/** Null when the event has no known actor (an unknown-account attempt). */
	userId: string | null;
	action: string | null;
	userName: string | null;
	userEmail: string | null;
	ipAddress: string | null;
	targetId: string | null;
	createdAt: Date | null;
};

const normalizeString = (
	value: string | null | undefined,
): string | undefined => {
	if (typeof value !== 'string') {
		return undefined;
	}

	const trimmed = value.trim();
	if (trimmed.length > 0) {
		return trimmed;
	}
	return undefined;
};

const normalizeNullableString = (
	value: string | null | undefined,
): string | null => normalizeString(value) ?? null;

const normalizeDate = (value: Date | null | undefined): Date | null => {
	if (!(value instanceof Date) || Number.isNaN(value.valueOf())) {
		return null;
	}

	return value;
};

const END_OF_DAY_SUFFIX = 'T23:59:59';

/** The API parses `end_date` with `DateTime.TryParse` (RoundtripKind), so a
 * bare `YYYY-MM-DD` resolves to midnight and the `CreatedAt <= endDate`
 * predicate excludes the whole end day. Send end-of-day instead; only bare
 * dates are rewritten — an already-qualified timestamp passes through. */
const normalizeEndDate = (
	value: string | null | undefined,
): string | undefined => {
	const normalized = normalizeString(value);
	if (!normalized) {
		return undefined;
	}

	if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
		return normalized;
	}

	return `${normalized}${END_OF_DAY_SUFFIX}`;
};

const normalizeActions = (
	actions: string[] | undefined,
): string[] | undefined => {
	if (!actions || actions.length === 0) {
		return undefined;
	}

	const normalized: string[] = [];
	const seen = new Set<string>();

	for (const action of actions) {
		const trimmed = action.trim();
		if (trimmed.length === 0 || seen.has(trimmed)) {
			continue;
		}

		seen.add(trimmed);
		normalized.push(trimmed);
	}

	if (normalized.length > 0) {
		return normalized;
	}
	return undefined;
};

type StaffAuditLogsQueryParameters = {
	q?: string;
	unknownActor?: 'true';
	actions?: string;
	startDate?: string;
	endDate?: string;
	timeZone?: string;
	sortId?: string;
	sortOrder?: SortOrder;
	cursor?: string;
	limit?: string;
};

export const buildFindStaffAuditLogsQueryParameters = (
	variables: StaffAuditLogsQueryVariables,
): StaffAuditLogsQueryParameters => {
	const actions = normalizeActions(variables.actions);

	return {
		...toListQueryParameters({
			q: variables.q,
			sortId: variables.sortId,
			sortOrder: variables.sortOrder,
			size: variables.size,
			pagination: { kind: 'cursor', cursor: variables.cursor },
		}),
		unknownActor: variables.unknownActor === true ? 'true' : undefined,
		// The backend binds multi-value action filters as a single CSV string
		// (Kiota exposes the param as a primitive — see the FindAuditLogs
		// handler's AuditLogActionsCsv).
		actions: actions?.join(','),
		startDate: normalizeString(variables.startDate),
		endDate: normalizeEndDate(variables.endDate),
		timeZone: normalizeString(variables.timeZone),
	};
};

export const toStaffAuditLogRows = (
	items: AuditLogListItem[] | null | undefined,
): StaffAuditLogRow[] => {
	const rows: StaffAuditLogRow[] = [];

	for (const item of items ?? []) {
		const id = normalizeString(item.id ?? undefined);
		if (!id) {
			continue;
		}

		rows.push({
			id,
			userId: normalizeNullableString(item.userId),
			action: normalizeNullableString(item.action),
			userName: normalizeNullableString(item.userName),
			userEmail: normalizeNullableString(item.userEmail),
			ipAddress: normalizeNullableString(item.ipAddress),
			targetId: normalizeNullableString(item.targetId),
			createdAt: normalizeDate(item.createdAt),
		});
	}

	return rows;
};

/**
 * The `staff-audit-logs` family (#2766): the cursor-paginated history, the
 * action registry the category filter resolves through, the row detail and the
 * filtered export. Each leaf reads through the staff session's client.
 */
export const staffAuditLogsApi = router(['staff', 'staff-audit-logs'], {
	logs: staff.query<FindAuditLogsResponse, StaffAuditLogsQueryVariables>({
		resource: 'staff audit logs',
		fetch: (client, variables) =>
			client.staff.auditLogs.get({
				queryParameters: buildFindStaffAuditLogsQueryParameters(variables),
			}),
	}),
	actions: staff.query<GetAuditLogActionsResponse>({
		resource: 'staff audit log actions',
		fetch: (client) => client.staff.auditLogs.actions.get(),
	}),
	detail: staff.query<AuditLogDetail, StaffAuditLogDetailsQueryVariables>({
		resource: 'staff audit log details',
		fetch: (client, { logId }) => client.staff.auditLogs.byLogId(logId).get(),
	}),
	/** The export is a file-download side-effect: its result may be undefined
	 * and the drawer owns its feedback (success toast, inline failure). */
	exportLogs: staff.mutation<ArrayBuffer | undefined, StaffAuditLogExportInput>(
		{
			run: (client, variables) => {
				const actions = normalizeActions(variables.actions);

				return client.staff.auditLogs.exportEscaped.get({
					queryParameters: {
						format: variables.format,
						q: normalizeString(variables.q),
						unknownActor: variables.unknownActor === true ? 'true' : undefined,
						actions: actions?.join(','),
						startDate: normalizeString(variables.startDate),
						endDate: normalizeEndDate(variables.endDate),
						// Same local days as the list the export mirrors.
						timeZone: getBrowserTimeZone(),
						language: variables.language,
					},
				});
			},
			meta: { silentSuccess: true, skipGlobalErrorHandler: true },
		},
	),
});

/** Entity-crumb query for the `/staff/audit-logs/$logId` detail route — the
 * detail declaration's own key and fetcher, so TanStack Query dedupes and a
 * cached log paints the crumb instantly. */
export const staffAuditLogCrumbQuery = (
	params: Record<string, string>,
): EntityCrumbQuery => ({
	queryKey: staffAuditLogsApi.detail.getKey({ logId: params.logId }),
	queryFn: async () =>
		staffAuditLogsApi.detail.fetcher({ logId: params.logId }),
});

/** The audit log's crumb name is its action key (the only stable human-
 * readable identifier an audit row carries). */
export const selectStaffAuditLogCrumbName = (
	data: unknown,
): string | undefined =>
	normalizeNullableString(
		(data as AuditLogDetail | null | undefined)?.action,
	) ?? undefined;

export const useStaffAuditLogsQuery = (
	variables: StaffAuditLogsQueryVariables,
	options?: { enabled?: boolean },
) =>
	staffAuditLogsApi.logs.useQuery({
		variables,
		enabled: options?.enabled ?? true,
	});

export const useAuditLogActionsQuery = () =>
	staffAuditLogsApi.actions.useQuery();

export const useStaffAuditLogDetailsQuery = (
	variables: StaffAuditLogDetailsQueryVariables,
	options?: { enabled?: boolean },
) =>
	staffAuditLogsApi.detail.useQuery({
		variables,
		enabled: options?.enabled ?? true,
	});

export const useExportStaffAuditLogsMutation = () =>
	staffAuditLogsApi.exportLogs.useMutation();
