import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { getClientManager } from '~/lib/api-client/client-manager';
import {
	type FailureDetail,
	failureDetailOf,
} from '~/lib/publishing/publication-failure';
import { toListQueryParameters } from '~/lib/query/list-query-parameters';

import type { ApiClient } from '@org/client-ts/apiClient';
import type {
	FindPostPublicationsResponse,
	FindScheduledPublicationsResponse,
	ScheduledPublicationItem,
} from '@org/client-ts/models/index';
import {
	buildScopedQueryOptions,
	scopedKey,
} from '@org/shared-ts/lib/query/create-hooks';

export const TENANT_SCHEDULED_PUBLICATIONS_QUERY_KEY = [
	'tenant-scheduled-publications',
] as const;

import {
	isPublicationWireStatus,
	type PublicationWireStatus,
} from '~/lib/publishing/publication-status';

const LOCAL_DATE_TIME_PATTERN =
	/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?$/;

export type ScheduledPublicationStatus = PublicationWireStatus;

export type ScheduledPublicationsQueryVariables = {
	from: Date;
	to: Date;
	statuses?: string[];
	cursor?: string;
	limit?: number;
};

export type ScheduledPublicationRow = {
	id: string;
	publicationId: string;
	postId: string | null;
	postBodyPreview: string | null;
	socialAccountId: string | null;
	accountDisplayHandle: string | null;
	status: string | null;
	/** The post's derived status: `failed` stays `failed` when only some of its
	 * destinations published (owner decision: no partially-failed status). */
	postStatus: string | null;
	/** Destinations of the post that are published. */
	publishedCount: number;
	/** Destinations of the post (a re-issued pair counts once). */
	destinationCount: number;
	/** A newer publication replaced this row: it is history, not a live row. */
	superseded: boolean;
	/** The destination overrides part of the post's content (it has a rendition). */
	customized: boolean;
	scheduledAtUtc: Date;
	scheduledAtLocal: string;
	timeZone: string | null;
	/** Sanitised, ≤ 2 KB failure cause for Failed/Paused rows; null otherwise
	 * (the entity invariant clears it on every non-failure transition). The
	 * queue/calendar surfaces it verbatim to render a truthful next
	 * action (transparent failure cause — owner product rule). */
	lastError: string | null;
	/** Failure category wire value on Failed/Paused rows, else null (#2653). */
	failureCategory: string | null;
	/** Stable code of the sentence the failure carries, else null (#2653). */
	failureReason: string | null;
	/** Numbers the failure sentence needs (failing segment, missing image), else undefined (#2653). */
	failureDetail?: FailureDetail;
};

const normalizeString = (
	value: string | null | undefined,
): string | undefined => {
	if (typeof value !== 'string') {
		return undefined;
	}

	const trimmed = value.trim();
	return trimmed.length > 0 ? trimmed : undefined;
};

const normalizeNullableString = (
	value: string | null | undefined,
): string | null => normalizeString(value) ?? null;

const normalizeStatuses = (
	statuses: string[] | undefined,
): ScheduledPublicationStatus[] | undefined => {
	if (!statuses || statuses.length === 0) {
		return undefined;
	}

	const normalized: ScheduledPublicationStatus[] = [];
	const seen = new Set<string>();
	for (const status of statuses) {
		const trimmed = status.trim();
		if (!isPublicationWireStatus(trimmed) || seen.has(trimmed)) {
			continue;
		}

		seen.add(trimmed);
		normalized.push(trimmed);
	}

	return normalized.length > 0 ? normalized : undefined;
};

export const buildFindScheduledPublicationsQueryParameters = (
	variables: ScheduledPublicationsQueryVariables,
) => ({
	from: variables.from.toISOString(),
	to: variables.to.toISOString(),
	...toListQueryParameters({
		size: variables.limit,
		pagination: { kind: 'cursor', cursor: variables.cursor },
	}),
	status: normalizeStatuses(variables.statuses)?.join(','),
});

const normalizeScheduledInstant = (
	value: Date | null | undefined,
): Date | null => {
	if (!(value instanceof Date) || Number.isNaN(value.valueOf())) {
		return null;
	}

	return value;
};

export const scheduledLocalCivilDate = (
	scheduledAtLocal: string,
): string | null => {
	const match = LOCAL_DATE_TIME_PATTERN.exec(scheduledAtLocal);
	if (!match) {
		return null;
	}

	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	const hour = Number(match[4]);
	const minute = Number(match[5]);
	const candidate = new Date(Date.UTC(year, month - 1, day, hour, minute));
	if (
		candidate.getUTCFullYear() !== year ||
		candidate.getUTCMonth() !== month - 1 ||
		candidate.getUTCDate() !== day ||
		candidate.getUTCHours() !== hour ||
		candidate.getUTCMinutes() !== minute
	) {
		return null;
	}

	return scheduledAtLocal.slice(0, 10);
};

const toScheduledPublicationRow = (
	item: ScheduledPublicationItem,
): ScheduledPublicationRow | null => {
	const publicationId = normalizeString(item.publicationId?.toString());
	const scheduledAtUtc = normalizeScheduledInstant(item.scheduledAtUtc);
	const scheduledAtLocal = normalizeString(item.scheduledAtLocal);
	if (
		!publicationId ||
		!scheduledAtUtc ||
		!scheduledAtLocal ||
		!scheduledLocalCivilDate(scheduledAtLocal)
	) {
		return null;
	}

	return {
		id: publicationId,
		publicationId,
		postId: normalizeNullableString(item.postId?.toString()),
		postBodyPreview: normalizeNullableString(item.postBodyPreview),
		socialAccountId: normalizeNullableString(item.socialAccountId?.toString()),
		accountDisplayHandle: normalizeNullableString(item.accountDisplayHandle),
		status: normalizeNullableString(item.status),
		postStatus: normalizeNullableString(item.postStatus),
		publishedCount: item.publishedCount ?? 0,
		destinationCount: item.destinationCount ?? 0,
		superseded: item.superseded ?? false,
		customized: item.customized ?? false,
		scheduledAtUtc,
		scheduledAtLocal,
		timeZone: normalizeNullableString(item.timeZone),
		lastError: normalizeNullableString(item.lastError),
		failureCategory: normalizeNullableString(item.failureCategory),
		failureReason: normalizeNullableString(item.failureReason),
		failureDetail: failureDetailOf(item),
	};
};

export const toScheduledPublicationRows = (
	data:
		| FindScheduledPublicationsResponse
		| FindPostPublicationsResponse
		| null
		| undefined,
): ScheduledPublicationRow[] => {
	const rows: ScheduledPublicationRow[] = [];
	for (const item of data?.data ?? []) {
		const row = toScheduledPublicationRow(item);
		if (row) {
			rows.push(row);
		}
	}

	return rows;
};

export const scheduledPublicationsQueryOptions = buildScopedQueryOptions<
	ApiClient,
	FindScheduledPublicationsResponse,
	ScheduledPublicationsQueryVariables
>(
	'tenant',
	{
		queryKeyFn: () => [...TENANT_SCHEDULED_PUBLICATIONS_QUERY_KEY],
		fetcher: async (client, variables) => {
			const result = await client.posts.publications.get({
				queryParameters:
					buildFindScheduledPublicationsQueryParameters(variables),
			});
			if (!result) {
				throw new Error('scheduled publications result was empty');
			}

			return result;
		},
	},
	{ clientAccessor: getClientManager() },
);

export const useScheduledPublicationsQuery = (
	variables: ScheduledPublicationsQueryVariables & { tenantId: string },
) =>
	useQuery({
		queryKey: scheduledPublicationsQueryOptions.queryKey(variables),
		queryFn: () => scheduledPublicationsQueryOptions.fetcher(variables),
	});

/** One post's own publications: every live status, no window, no paging. Shares
 * the tenant-scheduled-publications key, so the existing invalidation covers it. */
export const postPublicationsQueryOptions = buildScopedQueryOptions<
	ApiClient,
	FindPostPublicationsResponse,
	{ postId: string }
>(
	'tenant',
	{
		queryKeyFn: () => [...TENANT_SCHEDULED_PUBLICATIONS_QUERY_KEY],
		fetcher: async (client, variables) => {
			const result = await client.posts
				.byPostId(variables.postId)
				.publications.get();
			if (!result) {
				throw new Error('post publications result was empty');
			}

			return result;
		},
	},
	{ clientAccessor: getClientManager() },
);

export const usePostPublicationsQuery = (variables: {
	postId: string;
	tenantId: string;
}) =>
	useQuery({
		queryKey: postPublicationsQueryOptions.queryKey(variables),
		queryFn: () => postPublicationsQueryOptions.fetcher(variables),
	});

export type ScheduledPublicationsInfiniteVariables = {
	from: Date;
	to: Date;
	statuses?: string[];
	limit?: number;
};

const buildInfiniteVariablesPayload = (
	variables: ScheduledPublicationsInfiniteVariables & { tenantId: string },
) => ({
	from: variables.from.toISOString(),
	to: variables.to.toISOString(),
	...toListQueryParameters({
		size: variables.limit,
		pagination: { kind: 'cursor' },
	}),
	status: normalizeStatuses(variables.statuses)?.join(','),
});

export type ScheduledPublicationsInfiniteQueryVariables =
	ScheduledPublicationsInfiniteVariables & {
		tenantId: string;
		restartKey?: number;
	};

export const scheduledPublicationsInfiniteQueryOptions = {
	queryKey: (
		variables: ScheduledPublicationsInfiniteQueryVariables,
	): QueryKey => [
		'tenant',
		...TENANT_SCHEDULED_PUBLICATIONS_QUERY_KEY,
		variables.tenantId,
		buildInfiniteVariablesPayload(variables),
		variables.restartKey ?? 0,
	],
	fetcher: async (
		variables: ScheduledPublicationsInfiniteQueryVariables,
		pageParam: unknown,
		signal?: AbortSignal,
	) => {
		const cursor = typeof pageParam === 'string' ? pageParam : undefined;
		const client = getClientManager().getOrCreateClient(variables.tenantId);
		const result = await client.posts.publications.get({
			queryParameters: buildFindScheduledPublicationsQueryParameters({
				from: variables.from,
				to: variables.to,
				statuses: variables.statuses,
				cursor,
				limit: variables.limit,
			}),
		});
		if (!result) {
			throw new Error('scheduled publications result was empty');
		}
		void signal;
		return result;
	},
	initialPageParam: undefined as string | undefined,
	getNextPageParam: (
		lastPage: FindScheduledPublicationsResponse,
		_allPages: FindScheduledPublicationsResponse[],
		_lastPageParam: string | undefined,
		allPageParams: (string | undefined)[],
	) => {
		const next = lastPage.nextCursor;
		if (typeof next !== 'string' || next.length === 0) {
			return undefined;
		}
		if (allPageParams.includes(next)) {
			return undefined;
		}
		return next;
	},
};

/**
 * Tenant-scoped infinite walk for one bounded window.
 *
 * The query key encodes `tenant` + `tenant-scheduled-publications` + the
 * tenant id + the window/status/limit payload + the `restartKey`. The cursor
 * lives only inside `pageParam`, so an `invalidateQueries` against the
 * tenant scope (the contract `invalidateTenantScheduledPublications` already
 * honours) reaches every page of the walk and forces a full refetch — no
 * React state shadows the cached data.
 *
 * The cursor-cycle guard uses `allPageParams` (the pageParams TanStack Query
 * passes back to `getNextPageParam`): if a server hands back a `nextCursor`
 * we've already requested on any prior page, the walk terminates instead of
 * looping forever. A well-behaved backend returns `null`/`''` to mark the end;
 * a malicious or buggy backend that recycles a cursor is short-circuited here.
 */
export const useScheduledPublicationsInfiniteQuery = (
	variables: ScheduledPublicationsInfiniteQueryVariables,
) =>
	useInfiniteQuery({
		queryKey: scheduledPublicationsInfiniteQueryOptions.queryKey(variables),
		queryFn: ({ pageParam, signal }) =>
			scheduledPublicationsInfiniteQueryOptions.fetcher(
				variables,
				pageParam,
				signal,
			),
		initialPageParam:
			scheduledPublicationsInfiniteQueryOptions.initialPageParam,
		getNextPageParam:
			scheduledPublicationsInfiniteQueryOptions.getNextPageParam,
	});

/** Invalidates every scheduled-publication window for one tenant. */
export const invalidateTenantScheduledPublications = (
	qc: QueryClient,
	tenantId: string,
) =>
	qc.invalidateQueries({
		queryKey: [
			...scopedKey('tenant', TENANT_SCHEDULED_PUBLICATIONS_QUERY_KEY),
			tenantId,
		],
	});
