import type { QueryClient } from '@tanstack/react-query';
import { router } from 'react-query-kit';
import {
	type FailureDetail,
	failureDetailOf,
} from '~/lib/publishing/publication-failure';
import {
	isPublicationWireStatus,
	type PublicationWireStatus,
} from '~/lib/publishing/publication-status';
import { toListQueryParameters } from '~/lib/query/list-query-parameters';

import type {
	FindPostPublicationsResponse,
	FindScheduledPublicationsResponse,
	ScheduledPublicationItem,
} from '@org/client-ts/models/index';

import { tenant } from './kit';

const LOCAL_DATE_TIME_PATTERN =
	/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?$/;

export type ScheduledPublicationStatus = PublicationWireStatus;

export type ScheduledPublicationsQueryVariables = {
	/** The organisation the request reads through (`X-Tenant-Id`). */
	tenantId: string;
	from: Date;
	to: Date;
	statuses?: string[];
	cursor?: string;
	limit?: number;
};

type PostPublicationsQueryVariables = {
	tenantId: string;
	postId: string;
};

export type ScheduledPublicationRow = {
	id: string;
	publicationId: string;
	postId: string | null;
	postBodyPreview: string | null;
	socialAccountId: string | null;
	accountDisplayHandle: string | null;
	/** The account's network (API wire value, e.g. `bluesky`). */
	accountProvider: string | null;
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

/** What the list request needs, without the client scope. */
type ScheduledPublicationsListVariables = Omit<
	ScheduledPublicationsQueryVariables,
	'tenantId'
>;

export const buildFindScheduledPublicationsQueryParameters = (
	variables: ScheduledPublicationsListVariables,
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
		accountProvider: normalizeNullableString(item.accountProvider),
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

export type ScheduledPublicationsInfiniteQueryVariables = {
	tenantId: string;
	from: Date;
	to: Date;
	statuses?: string[];
	limit?: number;
	restartKey?: number;
};

/**
 * The `tenant-scheduled-publications` family (#2766): the bounded-window list,
 * one post's own publications and the calendar's infinite walk, all through the
 * client of the tenant the variables name.
 */
export const tenantScheduledPublicationsApi = router(
	['tenant', 'tenant-scheduled-publications'],
	{
		scheduled: tenant.query<
			FindScheduledPublicationsResponse,
			ScheduledPublicationsQueryVariables
		>({
			resource: 'scheduled publications',
			fetch: (client, variables) =>
				client.posts.publications.get({
					queryParameters:
						buildFindScheduledPublicationsQueryParameters(variables),
				}),
		}),
		/** One post's own publications: every live status, no window, no paging. */
		postPublications: tenant.query<
			FindPostPublicationsResponse,
			PostPublicationsQueryVariables
		>({
			resource: 'post publications',
			fetch: (client, variables) =>
				client.posts.byPostId(variables.postId).publications.get(),
		}),
		/**
		 * The calendar's infinite walk for one bounded window. The cursor lives
		 * only inside `pageParam`; `restartKey` is part of the variables so a
		 * restart lands on a fresh cache entry. The cursor-cycle guard uses
		 * `allPageParams`: if a server hands back a `nextCursor` already
		 * requested on any prior page, the walk terminates instead of looping.
		 */
		calendar: tenant.infiniteQuery<
			FindScheduledPublicationsResponse,
			ScheduledPublicationsInfiniteQueryVariables,
			string | undefined
		>({
			resource: 'scheduled publications',
			fetch: (client, variables, { pageParam }) =>
				client.posts.publications.get({
					queryParameters: buildFindScheduledPublicationsQueryParameters({
						from: variables.from,
						to: variables.to,
						statuses: variables.statuses,
						cursor: typeof pageParam === 'string' ? pageParam : undefined,
						limit: variables.limit,
					}),
				}),
			initialPageParam: undefined,
			getNextPageParam: (
				lastPage,
				_allPages,
				_lastPageParam,
				allPageParams,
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
		}),
	},
);

/**
 * Invalidates every scheduled-publication window for one tenant: the bounded
 * lists, the per-post publications and the calendar's infinite walk are
 * separate leaves, so each one is invalidated for that tenant only. The three
 * marks happen in one synchronous batch (Promise.all), never after the previous
 * leaf's refetch settled: a slow or hanging leaf must not keep the calendar
 * (and the queue) serving rows that are already stale.
 */
export const invalidateTenantScheduledPublications = async (
	qc: Pick<QueryClient, 'invalidateQueries'>,
	tenantId: string,
): Promise<void> => {
	await Promise.all([
		qc.invalidateQueries({
			queryKey: tenantScheduledPublicationsApi.scheduled.getKey({ tenantId }),
		}),
		qc.invalidateQueries({
			queryKey: tenantScheduledPublicationsApi.postPublications.getKey({
				tenantId,
			}),
		}),
		qc.invalidateQueries({
			queryKey: tenantScheduledPublicationsApi.calendar.getKey({ tenantId }),
		}),
	]);
};
