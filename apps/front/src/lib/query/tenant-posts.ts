import {
	createUntypedArray,
	createUntypedNull,
	createUntypedString,
} from '@microsoft/kiota-abstractions';
import type { QueryClient } from '@tanstack/react-query';
import { skipToken, useQueryClient } from '@tanstack/react-query';
import { router } from 'react-query-kit';
import { getClientManager } from '~/lib/api-client/client-manager';
import type { EntityCrumbQuery } from '~/lib/navigation/breadcrumbs';
import { toListQueryParameters } from '~/lib/query/list-query-parameters';
import {
	toTenantPostImage,
	toTenantPostImages,
} from '~/lib/query/tenant-post-image-model';
import type { TenantPostImage } from '~/lib/query/tenant-post-image-model';
import { invalidateTenantPublications } from '~/lib/query/tenant-publications';
import { invalidateTenantScheduledPublications } from '~/lib/query/tenant-scheduled-publications';
import type { TableSearchParams } from '~/lib/url-state/table-search-params';

import type {
	CreatePostBody,
	EditPostScheduleResponse,
	FindPostsForTenantResponse,
	PostDetail,
	UpdatePostBody,
} from '@org/client-ts/models/index';
import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { tenant } from './kit';

/** The posts table's query variables ARE the shared table search contract
 * (`~/lib/url-state/table-search-params`). */
export type TenantPostsQueryVariables = TableSearchParams;

export type TenantPostRow = {
	id: string;
	excerpt: string;
	projectId: string | null;
	status: string | null;
	createdByUserId: string | null;
	createdAt: Date | null;
	updatedAt: Date | null;
};

export type TenantPostDetails = {
	id: string;
	body: string;
	projectId: string | null;
	status: string | null;
	createdByUserId: string | null;
	createdAt: Date | null;
	updatedAt: Date | null;
	image: TenantPostImage | null;
	/** The post's images in publish order (up to four). */
	images: TenantPostImage[];
	/** Follow-up segments (segments 2..N) of a thread, in order; [] for a plain post. */
	segments: TenantPostSegment[];
	/** Leading segments already published: read-only in the editor. */
	publishedSegmentCount: number;
	/** A just-created thread only: why its follow-up ids could not be read
	 * back (an ended session). The post exists, so the caller records it
	 * before it reports this. */
	segmentsReadError?: Error;
};

type TenantPostSegment = {
	/** Stable id: image routes and `segmentIds` on save refer to it. */
	id: string;
	/** 1-based place in the thread (2..N). */
	number: number;
	body: string;
	/** The segment's own images in publish order. */
	images: TenantPostImage[];
};

export type SavePostInput = {
	postId?: string;
	body: string;
	projectId: string | null;
	/** Follow-up texts. Undefined leaves the post's segments untouched. */
	segments?: string[];
	/** The stored segment each follow-up text continues (undefined = a new one),
	 * so a reorder or removal keeps every segment's images with its text. */
	segmentIds?: (string | undefined)[];
};

// ── Normalization helpers ──────────────────────────────────────────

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

const normalizeDate = (
	value: Date | string | null | undefined,
): Date | null => {
	let d: Date | null = null;

	if (value instanceof Date) {
		d = value;
	} else if (typeof value === 'string' && value.length > 0) {
		d = new Date(value);
	}

	if (d !== null && !Number.isNaN(d.valueOf())) {
		return d;
	}
	return null;
};

// ── Query parameter builder ────────────────────────────────────────

export const buildFindTenantPostsQueryParameters = (
	variables: TenantPostsQueryVariables,
) =>
	toListQueryParameters({
		q: variables.q,
		sortId: variables.sortId,
		sortOrder: variables.sortOrder,
		size: variables.size,
		pagination: { kind: 'cursor', cursor: variables.cursor },
	});

// ── Row / detail mappers ───────────────────────────────────────────

export const toTenantPostRows = (
	data: FindPostsForTenantResponse | null | undefined,
): TenantPostRow[] => {
	const rows: TenantPostRow[] = [];

	for (const item of data?.data ?? []) {
		const id = normalizeString(item.id?.toString());
		const excerpt = normalizeString(item.bodyPreview) ?? '';

		if (!id || !excerpt) {
			continue;
		}

		rows.push({
			id,
			excerpt,
			projectId: normalizeNullableString(item.projectId?.toString()),
			status: normalizeNullableString(item.status),
			createdByUserId: normalizeNullableString(
				item.createdByUserId?.toString(),
			),
			createdAt: normalizeDate(item.createdAt),
			updatedAt: normalizeDate(item.updatedAt),
		});
	}

	return rows;
};

export const toTenantPostDetails = (
	result: PostDetail | null | undefined,
): TenantPostDetails | null => {
	const id = normalizeString(result?.id?.toString());
	const body = normalizeString(result?.body);

	if (!id || !body) {
		return null;
	}

	return {
		id,
		body,
		projectId: normalizeNullableString(result?.projectId?.toString()),
		status: normalizeNullableString(result?.status),
		createdByUserId: normalizeNullableString(
			result?.createdByUserId?.toString(),
		),
		createdAt: normalizeDate(result?.createdAt),
		updatedAt: normalizeDate(result?.updatedAt),
		image: toTenantPostImage(result?.image),
		images: toTenantPostImages(result?.images),
		segments: (result?.segments ?? []).map((segment) => ({
			id: segment.id?.toString() ?? '',
			number: segment.number ?? 0,
			body: segment.body ?? '',
			images: toTenantPostImages(segment.images),
		})),
		publishedSegmentCount: result?.publishedSegmentCount ?? 0,
	};
};

const toUntypedSegments = (segments: string[]) =>
	createUntypedArray(segments.map((text) => createUntypedString(text)));

// ── Router ─────────────────────────────────────────────────────────

/**
 * The `tenant-posts` family (#2766): the drafts list and the editor detail,
 * plus the delete mutation, all read through the client of the tenant the
 * variables name. The keys are
 * `['tenant', 'tenant-posts', 'list', variables]` and
 * `['tenant', 'tenant-posts', 'detail', variables]`; the invalidation helper
 * below uses these same declarations.
 */
export const tenantPostsApi = router(['tenant', 'tenant-posts'], {
	list: tenant.query<
		FindPostsForTenantResponse,
		TenantPostsQueryVariables & { tenantId: string }
	>({
		resource: 'tenant posts',
		fetch: (client, variables) =>
			client.posts.get({
				queryParameters: buildFindTenantPostsQueryParameters(variables),
			}),
	}),
	detail: tenant.query<PostDetail, { postId: string; tenantId: string }>({
		resource: 'tenant post details',
		// The editor reads a post again only when it is 30s old; the loader
		// reads the same declaration, so both freshness paths stay equal.
		staleTime: 30_000,
		fetch: (client, variables) => client.posts.byPostId(variables.postId).get(),
	}),
	delete: tenant.mutation<void, { postId: string; tenantId: string }>({
		run: async (client, variables) => {
			await client.posts.byPostId(variables.postId).delete();
		},
		meta: { successMessage: 'post-deleted-success' },
	}),
	/** `DELETE /posts/{postId}/schedule`: the answer of the server (done, nothing
	 * to cancel, kept for review) is the message; a missing post is answered
	 * inside the confirmation. */
	cancelSchedule: tenant.mutation<
		unknown,
		{ postId: string; tenantId: string }
	>({
		run: (client, { postId }) =>
			client.posts.byPostId(postId).schedule.delete(),
		meta: { showSuccessToast: true, silentFailureKeys: ['not-found'] },
	}),
	/** `PATCH /posts/{postId}/schedule`: one instant and zone for every
	 * scheduled or paused publication of the post. The drawer says every
	 * outcome itself (refused, nothing moved, answer lost). */
	moveSchedule: tenant.mutation<
		EditPostScheduleResponse | undefined,
		{ postId: string; tenantId: string; scheduledAt: string; timeZone: string }
	>({
		run: (client, { postId, scheduledAt, timeZone }) =>
			client.posts.byPostId(postId).schedule.patch({
				scheduledAtLocal: createUntypedString(scheduledAt),
				timeZone: createUntypedString(timeZone),
			}),
		meta: { silentSuccess: true, skipGlobalErrorHandler: true },
	}),
});

/** What a page passes while the workspace tenant may still be unresolved. */
type TenantPostsQueryInput = Omit<TenantPostsQueryVariables, 'tenantId'> & {
	tenantId: string | null;
};

export const useTenantPostsQuery = ({
	tenantId,
	...rest
}: TenantPostsQueryInput) =>
	tenantPostsApi.list.useQuery({
		// No request until the tenant is resolved.
		variables: tenantId === null ? skipToken : { tenantId, ...rest },
	});

export const useTenantPostDetailsQuery = (
	variables: { postId: string; tenantId: string | null },
	opts?: { enabled?: boolean },
) =>
	tenantPostsApi.detail.useQuery({
		// No request until the tenant is resolved.
		variables:
			variables.tenantId === null
				? skipToken
				: { postId: variables.postId, tenantId: variables.tenantId },
		enabled: opts?.enabled ?? true,
	});

// ── Single savePost writer (drawer + edit page) ────────────────────

/** The stored follow-ups of a just-created post: the create answer carries no
 * segment ids, and a follow-up's images attach to its id. A failed read never
 * fails the save (the post exists: a retry would create a second one), the
 * caller finds no id for the segment and reports it. */
export const readCreatedSegments = async (
	tenantId: string,
	postId: string,
): Promise<TenantPostDetails['segments']> => {
	const client = getClientManager().getOrCreateClient(tenantId);
	try {
		return (
			toTenantPostDetails(await client.posts.byPostId(postId).get())
				?.segments ?? []
		);
	} catch (error) {
		// A session that ended is not "no segments": the centralized logout
		// must see it.
		if (shouldLogoutForFailure(error)) {
			throw error;
		}
		return [];
	}
};

export const savePost = async (
	input: SavePostInput & { tenantId: string },
): Promise<TenantPostDetails> => {
	const client = getClientManager().getOrCreateClient(input.tenantId);
	const body = input.body.trim();

	if (!body) {
		throw new Error('body is required');
	}

	if (input.postId) {
		const patchBody: UpdatePostBody = {};

		patchBody.body = createUntypedString(body);

		if (input.projectId === null) {
			patchBody.projectId = null;
		} else if (input.projectId) {
			patchBody.projectId = createUntypedString(input.projectId);
		}

		if (input.segments !== undefined) {
			// Blank follow-ups are sent as they are: the server names the empty
			// segment (422) instead of the save silently renumbering the thread.
			patchBody.segments = toUntypedSegments(input.segments);
			if (input.segmentIds !== undefined) {
				patchBody.segmentIds = createUntypedArray(
					input.segmentIds.map((id) =>
						id === undefined ? createUntypedNull() : createUntypedString(id),
					),
				);
			}
		}

		const result = await client.posts.byPostId(input.postId).patch(patchBody);

		if (!result) {
			throw new Error('update post result was empty');
		}

		const details = toTenantPostDetails(result as PostDetail);

		if (!details) {
			throw new Error('malformed post update payload');
		}

		return details;
	}

	// Kiota's UntypedString fields are added conditionally, so the generated
	// optional-field DTO beats a literal frozen by `satisfies`.
	const createBody: CreatePostBody = {};

	createBody.body = createUntypedString(body);

	if (input.projectId) {
		createBody.projectId = createUntypedString(input.projectId);
	}

	const followUps = input.segments ?? [];
	if (followUps.length > 0) {
		createBody.segments = toUntypedSegments(followUps);
	}

	const result = await client.posts.post(createBody);

	if (!result) {
		throw new Error('create post result was empty');
	}

	const created = result as PostDetail;
	const createdId = created.id?.toString() ?? '';
	const details: TenantPostDetails = {
		id: createdId,
		body,
		projectId: normalizeNullableString(created.projectId?.toString()),
		status: 'draft',
		createdByUserId: null,
		image: null,
		images: [],
		segments: [],
		publishedSegmentCount: 0,
		createdAt: new Date(),
		updatedAt: new Date(),
	};
	if (followUps.length > 0) {
		try {
			details.segments = await readCreatedSegments(input.tenantId, createdId);
		} catch (error) {
			details.segmentsReadError =
				error instanceof Error ? error : new Error('segment read failed');
		}
	}

	return details;
};

// ── Invalidation ───────────────────────────────────────────────────

/**
 * Post-mutation cache refresh for BOTH post surfaces (#359 rule: line +
 * list). The list (`'list'`) and detail (`'detail'`) leaves are siblings, so
 * the list prefix never reaches the saved/deleted post's own detail entry;
 * invalidate the list page family and the details family of this tenant
 * explicitly. A partial `{ tenantId }` matches every page's full variables
 * object.
 */
export const invalidateTenantPosts = async (
	qc: QueryClient,
	tenantId: string,
): Promise<void> => {
	await Promise.all([
		qc.invalidateQueries({
			queryKey: tenantPostsApi.list.getKey({ tenantId }),
		}),
		qc.invalidateQueries({
			queryKey: tenantPostsApi.detail.getKey({ tenantId }),
		}),
	]);
};

// ── Mutations ──────────────────────────────────────────────────────

export const useDeleteTenantPostMutation = () => {
	const queryClient = useQueryClient();

	return tenantPostsApi.delete.useMutation({
		onSuccess: (_data, variables) => {
			void invalidateTenantPosts(queryClient, variables.tenantId);
			void invalidateTenantScheduledPublications(
				queryClient,
				variables.tenantId,
			);
			void invalidateTenantPublications(queryClient, variables.tenantId);
		},
	});
};

/** Cancelling or moving a schedule changes every list at once (queue, calendar, drafts,
 * history, the post page). Whatever the answer was (done, refused, gone), they
 * are read again: the screen must not keep what the server no longer has. */
export const invalidateAfterScheduleChange = async (
	queryClient: QueryClient,
	tenantId: string,
): Promise<void> => {
	await Promise.all([
		invalidateTenantPosts(queryClient, tenantId),
		invalidateTenantScheduledPublications(queryClient, tenantId),
		invalidateTenantPublications(queryClient, tenantId),
	]);
};

export const useCancelPostScheduleMutation = () => {
	const queryClient = useQueryClient();

	return tenantPostsApi.cancelSchedule.useMutation({
		onSettled: (_data, _error, variables) => {
			void invalidateAfterScheduleChange(queryClient, variables.tenantId);
		},
	});
};

export const useMovePostScheduleMutation = () => {
	const queryClient = useQueryClient();

	return tenantPostsApi.moveSchedule.useMutation({
		onSettled: (_data, _error, variables) => {
			void invalidateAfterScheduleChange(queryClient, variables.tenantId);
		},
	});
};

// ── Invalidation ───────────────────────────────────────────────────
// (invalidateTenantPosts lives above, before the mutations that call it.)

// ── Breadcrumb helpers ─────────────────────────────────────────────

/** A breadcrumb has only the URL params, never the workspace tenant: it was
 * fetching with an empty tenant id, which always failed and left the crumb on
 * its error dash (#2410). The route declares `workspaceTenant`, so the crumb
 * resolves the tenant like the page (shared picker query + same resolver),
 * waits for it, and the key IS the page's own. `tenantId` is null only while
 * that query is disabled. */
export const tenantPostCrumbQuery = (
	params: Record<string, string>,
	{ tenantId }: { tenantId: string | null },
): EntityCrumbQuery => {
	const postId = params.postId ?? '';

	if (tenantId === null) {
		// The crumb's query is disabled until the tenant resolves: it warms no
		// declared leaf, so it is a family-scoped placeholder that never runs.
		return {
			queryKey: [...tenantPostsApi.getKey(), 'crumb-pending', postId],
			queryFn: () => Promise.reject(new Error('workspace tenant not resolved')),
		};
	}

	const variables = { postId, tenantId };

	return {
		queryKey: tenantPostsApi.detail.getKey(variables),
		queryFn: async () => tenantPostsApi.detail.fetcher(variables),
	};
};

const CRUMB_NAME_MAX = 60;

/** The first line of the body, shortened: a body can run to 20 000 characters. */
export const selectTenantPostCrumbName = (data: unknown) => {
	const d = toTenantPostDetails(data as PostDetail | null);
	const firstLine = d?.body.trim().split('\n')[0]?.trim();
	if (!firstLine) {
		return undefined;
	}
	if (firstLine.length <= CRUMB_NAME_MAX) {
		return firstLine;
	}
	return `${firstLine.slice(0, CRUMB_NAME_MAX - 1)}…`;
};
