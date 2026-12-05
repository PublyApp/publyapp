import { useMutation, useQuery } from '@tanstack/react-query';
import { getClientManager } from '~/lib/api-client/client-manager';
import type { EntityCrumbQuery } from '~/lib/navigation/breadcrumbs';
import type { SortOrder } from '~/lib/url-state/table-search-params';

import type { ApiClient } from '@org/client-ts/apiClient';
import type {
	AuditLogDetail,
	AuditLogListItem,
	FindAuditLogsResponse,
	GetAuditLogActionsResponse,
} from '@org/client-ts/models/index';
import {
	buildScopedMutationOptions,
	buildScopedQueryOptions,
} from '@org/shared-ts/lib/query/create-hooks';

export type StaffAuditLogsQueryVariables = {
	q?: string;
	/** Narrows to the events with no actor: the « (unknown) » actor facet. */
	unknownActor?: boolean;
	actions?: string[];
	startDate?: string;
	endDate?: string;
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

/** @internal Unscoped — `scopedKey('staff', …)` is the only way to build an
 * invalidation/removal key from this. */
export const STAFF_AUDIT_LOGS_QUERY_KEY = ['staff-audit-logs'] as const;
export const STAFF_AUDIT_LOG_DETAILS_QUERY_KEY = [
	...STAFF_AUDIT_LOGS_QUERY_KEY,
	'detail',
] as const;
const STAFF_AUDIT_LOG_ACTIONS_QUERY_KEY = [
	...STAFF_AUDIT_LOGS_QUERY_KEY,
	'actions',
] as const;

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

const isPositiveSafeInteger = (value: number | undefined): value is number =>
	typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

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
		q: normalizeString(variables.q),
		unknownActor: variables.unknownActor === true ? 'true' : undefined,
		// The backend binds multi-value action filters as a single CSV string
		// (Kiota exposes the param as a primitive — see the FindAuditLogs
		// handler's AuditLogActionsCsv).
		actions: actions?.join(','),
		startDate: normalizeString(variables.startDate),
		endDate: normalizeEndDate(variables.endDate),
		sortId: normalizeString(variables.sortId),
		sortOrder: variables.sortOrder,
		cursor: normalizeString(variables.cursor),
		limit: isPositiveSafeInteger(variables.size)
			? String(variables.size)
			: undefined,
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

export const staffAuditLogsQueryOptions = buildScopedQueryOptions<
	ApiClient,
	FindAuditLogsResponse,
	StaffAuditLogsQueryVariables
>(
	'staff',
	{
		queryKeyFn: () => [...STAFF_AUDIT_LOGS_QUERY_KEY],
		fetcher: async (client, variables) => {
			const result = await client.staff.auditLogs.get({
				queryParameters: buildFindStaffAuditLogsQueryParameters(variables),
			});

			if (!result) {
				throw new Error('staff audit logs result was empty');
			}

			return result;
		},
	},
	{ clientAccessor: getClientManager() },
);

export const staffAuditLogActionsQueryOptions = buildScopedQueryOptions<
	ApiClient,
	GetAuditLogActionsResponse,
	Record<string, never>
>(
	'staff',
	{
		queryKeyFn: () => [...STAFF_AUDIT_LOG_ACTIONS_QUERY_KEY],
		fetcher: async (client) => {
			const result = await client.staff.auditLogs.actions.get();

			if (!result) {
				throw new Error('staff audit log actions result was empty');
			}

			return result;
		},
	},
	{ clientAccessor: getClientManager() },
);

export const staffAuditLogDetailsQueryOptions = buildScopedQueryOptions<
	ApiClient,
	AuditLogDetail,
	StaffAuditLogDetailsQueryVariables
>(
	'staff',
	{
		queryKeyFn: () => [...STAFF_AUDIT_LOG_DETAILS_QUERY_KEY],
		fetcher: async (client, variables) => {
			const result = await client.staff.auditLogs
				.byLogId(variables.logId)
				.get();

			if (!result) {
				throw new Error('staff audit log details result was empty');
			}

			return result;
		},
	},
	{ clientAccessor: getClientManager() },
);

export const exportStaffAuditLogsMutationOptions = buildScopedMutationOptions<
	ApiClient,
	ArrayBuffer | undefined,
	StaffAuditLogExportInput
>(
	'staff',
	{
		mutationKeyFn: () => [...STAFF_AUDIT_LOGS_QUERY_KEY, 'export'],
		mutationFn: (client, variables) => {
			const actions = normalizeActions(variables.actions);

			return client.staff.auditLogs.exportEscaped.get({
				queryParameters: {
					format: variables.format,
					q: normalizeString(variables.q),
					unknownActor: variables.unknownActor === true ? 'true' : undefined,
					actions: actions?.join(','),
					startDate: normalizeString(variables.startDate),
					endDate: normalizeEndDate(variables.endDate),
				},
			});
		},
		meta: { silentSuccess: true, skipGlobalErrorHandler: true },
	},
	{ clientAccessor: getClientManager() },
);

export const useStaffAuditLogsQuery = (
	variables: StaffAuditLogsQueryVariables,
	options?: { enabled?: boolean },
) =>
	useQuery({
		queryKey: staffAuditLogsQueryOptions.queryKey(variables),
		queryFn: () => staffAuditLogsQueryOptions.fetcher(variables),
		enabled: options?.enabled ?? true,
	});

/** Entity-crumb query for the `/staff/audit-logs/$logId` detail route — same
 * query key as `useStaffAuditLogDetailsQuery`, so TanStack Query dedupes and
 * a cached log paints the crumb instantly. */
export const staffAuditLogCrumbQuery = (
	params: Record<string, string>,
): EntityCrumbQuery => ({
	queryKey: staffAuditLogDetailsQueryOptions.queryKey({
		logId: params.logId,
	}),
	queryFn: () =>
		staffAuditLogDetailsQueryOptions.fetcher({ logId: params.logId }),
});

/** The audit log's crumb name is its action key (the only stable human-
 * readable identifier an audit row carries). */
export const selectStaffAuditLogCrumbName = (
	data: unknown,
): string | undefined =>
	normalizeNullableString(
		(data as AuditLogDetail | null | undefined)?.action,
	) ?? undefined;

export const useAuditLogActionsQuery = () =>
	useQuery({
		queryKey: staffAuditLogActionsQueryOptions.queryKey({}),
		queryFn: () => staffAuditLogActionsQueryOptions.fetcher({}),
	});

export const useStaffAuditLogDetailsQuery = (
	variables: StaffAuditLogDetailsQueryVariables,
	options?: {
		enabled?: boolean;
	},
) =>
	useQuery({
		queryKey: staffAuditLogDetailsQueryOptions.queryKey(variables),
		queryFn: () => staffAuditLogDetailsQueryOptions.fetcher(variables),
		enabled: options?.enabled ?? true,
	});

export const useExportStaffAuditLogsMutation = () =>
	useMutation(exportStaffAuditLogsMutationOptions);
