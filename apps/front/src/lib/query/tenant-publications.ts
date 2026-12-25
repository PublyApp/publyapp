import { createUntypedString } from '@microsoft/kiota-abstractions';
import type { QueryClient } from '@tanstack/react-query';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'react-query-kit';
import type { WireDestination } from '~/lib/publishing/destination-overrides';
import {
	type FailureDetail,
	failureDetailOf,
} from '~/lib/publishing/publication-failure';
import {
	isPublicationWireStatus,
	type PublicationWireStatus,
} from '~/lib/publishing/publication-status';
import { toListQueryParameters } from '~/lib/query/list-query-parameters';
import { toUntypedDestinations } from '~/lib/query/publication-wire';

import type {
	FindPublicationsForTenantResponse,
	PublicationListItem,
	PublishNowBody,
	SchedulePostBody,
} from '@org/client-ts/models/index';

import { tenant } from './kit';
import { invalidateTenantScheduledPublications } from './tenant-scheduled-publications';

export type TenantPublicationsQueryVariables = {
	/** The organisation the request reads through (`X-Tenant-Id`). */
	tenantId: string;
	/** Raw values (URL state arrives as strings); validated against the
	 * `TENANT_PUBLICATION_STATUSES` vocabulary at build time — unknown entries
	 * are dropped fail-closed so the wire never carries drift (the backend
	 * answers 422 on any unknown status). */
	statuses?: string[];
	cursor?: string;
	limit?: number;
};

export type TenantPublicationRow = {
	id: string;
	postId: string | null;
	socialAccountId: string | null;
	accountLabel: string | null;
	/** The account's network (API wire value, e.g. `bluesky`). */
	accountProvider: string | null;
	postExcerpt: string | null;
	status: string | null;
	externalUrl: string | null;
	lastError: string | null;
	/** Failure category wire value on Failed/Paused rows (#647). */
	failureCategory: string | null;
	/** Stable code of the sentence the failure carries, else null (#2653). */
	failureReason: string | null;
	/** Numbers the failure sentence needs (failing segment, missing image), else undefined (#2653). */
	failureDetail?: FailureDetail;
	attempts: number;
	/** The account is Active (not needs-reconnect / revoked / gone). */
	accountUsable: boolean;
	/** A newer publication exists for the same post and account. */
	superseded: boolean;
	/** The destination overrides part of the post's content (it has a rendition). */
	customized: boolean;
	updatedAt: Date | null;
	/** Thread progress: segments published so far / total segments (1 = plain post). */
	segmentsPublished: number;
	segmentsTotal: number;
	/** The post's derived status and its destination counts, as on queue rows. */
	postStatus: string | null;
	publishedCount: number;
	destinationCount: number;
};

// ── Status vocabulary guard ────────────────────────────────────────

/** Backward-compat re-export — prefer isPublicationWireStatus. */
export const isTenantPublicationStatus = isPublicationWireStatus;

const normalizeStatuses = (
	statuses: string[] | undefined,
): PublicationWireStatus[] | undefined => {
	if (!statuses || statuses.length === 0) {
		return undefined;
	}

	const normalized: PublicationWireStatus[] = [];
	const seen = new Set<string>();

	for (const status of statuses ?? []) {
		const trimmed = status.trim();

		if (!isPublicationWireStatus(trimmed) || seen.has(trimmed)) {
			continue;
		}

		seen.add(trimmed);
		normalized.push(trimmed);
	}

	if (normalized.length === 0) {
		return undefined;
	}
	return normalized;
};

// ── Normalization helpers ──────────────────────────────────────────

const normalizeString = (
	value: string | null | undefined,
): string | undefined => {
	if (typeof value !== 'string') {
		return undefined;
	}

	const trimmed = value.trim();
	if (trimmed.length === 0) {
		return undefined;
	}
	return trimmed;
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

/** What the list request needs, without the client scope. */
type TenantPublicationsListVariables = Omit<
	TenantPublicationsQueryVariables,
	'tenantId'
>;

export const buildFindTenantPublicationsQueryParameters = (
	variables: TenantPublicationsListVariables,
) => ({
	...toListQueryParameters({
		size: variables.limit,
		pagination: { kind: 'cursor', cursor: variables.cursor },
	}),
	// The backend binds multi-value status filters as one CSV string.
	status: normalizeStatuses(variables.statuses)?.join(','),
});

// ── Row mapper ─────────────────────────────────────────────────────

export const toTenantPublicationRows = (
	data: FindPublicationsForTenantResponse | null | undefined,
): TenantPublicationRow[] => {
	const rows: TenantPublicationRow[] = [];

	for (const item of data?.data ?? []) {
		const row = toTenantPublicationRow(item);

		if (row) {
			rows.push(row);
		}
	}

	return rows;
};

const toTenantPublicationRow = (
	item: PublicationListItem,
): TenantPublicationRow | null => {
	const id = normalizeString(item.id?.toString());

	if (!id) {
		return null;
	}

	return {
		id,
		postId: normalizeNullableString(item.postId?.toString()),
		socialAccountId: normalizeNullableString(item.socialAccountId?.toString()),
		accountLabel: normalizeNullableString(item.accountLabel),
		accountProvider: normalizeNullableString(item.accountProvider),
		postExcerpt: normalizeNullableString(item.postExcerpt),
		status: normalizeNullableString(item.status),
		externalUrl: normalizeNullableString(item.externalUrl),
		lastError: normalizeNullableString(item.lastError),
		failureCategory: normalizeNullableString(item.failureCategory),
		failureReason: normalizeNullableString(item.failureReason),
		failureDetail: failureDetailOf(item),
		attempts: item.attempts ?? 0,
		accountUsable: item.accountUsable ?? false,
		superseded: item.superseded ?? false,
		customized: item.customized ?? false,
		updatedAt: normalizeDate(item.updatedAt),
		segmentsPublished: item.segmentsPublished ?? 0,
		segmentsTotal: item.segmentsTotal ?? 1,
		postStatus: normalizeNullableString(item.postStatus),
		publishedCount: item.publishedCount ?? 0,
		destinationCount: item.destinationCount ?? 0,
	};
};

// ── Declarations (#2766) ───────────────────────────────────────────

/** Wire body for `POST /posts/{postId}/publish-now` (#2172): one
 * `destinations[]` item per selected account, `overrides` only on the ones
 * that customize something. Kiota types the open field as an `UntypedNode`. */
const buildPublishNowBody = (destinations: WireDestination[]): PublishNowBody =>
	destinations.length === 0
		? {}
		: { destinations: toUntypedDestinations(destinations) };

/** Wire body for `POST /posts/{postId}/schedule`: `scheduledAtLocal` is the
 * "same time for all" instant (ISO 8601 UTC) every destination without its
 * own `scheduledAt` takes; `timeZone` is the IANA zone the schedule is shown in. */
const buildScheduleBody = (variables: {
	destinations: WireDestination[];
	scheduledAt: string;
	timeZone: string;
}): SchedulePostBody => ({
	destinations: toUntypedDestinations(variables.destinations),
	scheduledAtLocal: createUntypedString(variables.scheduledAt),
	timeZone: createUntypedString(variables.timeZone),
});

type PublishNowVariables = {
	tenantId: string;
	postId: string;
	destinations: WireDestination[];
};

type SchedulePostVariables = PublishNowVariables & {
	scheduledAt: string;
	timeZone: string;
};

type PublicationActionVariables = {
	tenantId: string;
	publicationId: string;
};

/**
 * The `tenant-publications` family (#2766): the history list plus the four
 * publication actions, each declared once with its key and fetcher.
 */
export const tenantPublicationsApi = router(['tenant', 'tenant-publications'], {
	history: tenant.query<
		FindPublicationsForTenantResponse,
		TenantPublicationsQueryVariables
	>({
		resource: 'tenant publications',
		fetch: (client, variables) =>
			client.publishing.publications.get({
				queryParameters: buildFindTenantPublicationsQueryParameters(variables),
			}),
	}),
	publishNow: tenant.mutation<unknown, PublishNowVariables>({
		run: (client, variables) =>
			client.posts
				.byPostId(variables.postId)
				.publishNow.post(buildPublishNowBody(variables.destinations)),
		meta: { successMessage: 'publish-now-success' },
	}),
	/** The composer owns the feedback (inline failure, navigation on success). */
	schedule: tenant.mutation<unknown, SchedulePostVariables>({
		run: (client, variables) =>
			client.posts
				.byPostId(variables.postId)
				.schedule.post(buildScheduleBody(variables)),
		meta: { silentSuccess: true, skipGlobalErrorHandler: true },
	}),
	/** `POST /posts/publications/{id}/retry`: re-queues a Failed/Paused
	 * publication under its existing idempotency key. */
	retry: tenant.mutation<unknown, PublicationActionVariables>({
		run: (client, { publicationId }) =>
			client.posts.publications.byPublicationId(publicationId).retry.post(),
		meta: { successMessage: 'publication-retry-success' },
	}),
	/** `POST /posts/publications/{id}/mark-published`: the user confirmed a
	 * needs-review publication is on the provider. */
	markPublished: tenant.mutation<unknown, PublicationActionVariables>({
		run: (client, { publicationId }) =>
			client.posts.publications
				.byPublicationId(publicationId)
				.markPublished.post(),
		meta: { successMessage: 'publication-mark-published-success' },
	}),
});

export const useRetryPublicationMutation = () => {
	const queryClient = useQueryClient();

	return tenantPublicationsApi.retry.useMutation({
		onSuccess: async (_data, variables) => {
			await invalidateTenantPublications(queryClient, variables.tenantId);
			await invalidateTenantScheduledPublications(
				queryClient,
				variables.tenantId,
			);
		},
	});
};

export const useMarkPublicationPublishedMutation = () => {
	const queryClient = useQueryClient();

	return tenantPublicationsApi.markPublished.useMutation({
		onSuccess: async (_data, variables) => {
			await invalidateTenantPublications(queryClient, variables.tenantId);
		},
	});
};

// ── Invalidation ───────────────────────────────────────────────────

export const invalidateTenantPublications = (
	qc: Pick<QueryClient, 'invalidateQueries'>,
	tenantId: string,
) =>
	qc.invalidateQueries({
		queryKey: tenantPublicationsApi.history.getKey({ tenantId }),
	});
