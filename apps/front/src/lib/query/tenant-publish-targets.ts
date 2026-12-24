import type { QueryClient } from '@tanstack/react-query';
import { router } from 'react-query-kit';
import { isSupportedProvider } from '~/lib/providers/provider-descriptors';
import type {
	DestinationLimits,
	TextLimit,
} from '~/lib/text-counter/text-counter';

import type {
	GetPublishTargetsForTenantResponse,
	PublishTargetItem,
	PublishTargetLimits,
} from '@org/client-ts/models/index';

import { tenant } from './kit';

export type TenantPublishTarget = {
	id: string;
	label: string | null;
	provider: string;
	/** Effective capability (text, images); null when the API sent none. */
	limits: DestinationLimits | null;
};

/** The server's attach-time image caps (any destination): the picker's cap
 * while no destination limits are known. Null when the API sent none. */
export const toAttachLimits = (
	data: GetPublishTargetsForTenantResponse | null | undefined,
): Pick<
	DestinationLimits,
	'maxImages' | 'maxImageBytes' | 'acceptedImageContentTypes'
> | null => {
	const wire = data?.attachLimits;
	if (
		!wire ||
		typeof wire.maxImages !== 'number' ||
		typeof wire.maxImageBytes !== 'number' ||
		!wire.acceptedImageContentTypes
	) {
		return null;
	}
	return {
		maxImages: wire.maxImages,
		maxImageBytes: wire.maxImageBytes,
		acceptedImageContentTypes: wire.acceptedImageContentTypes,
	};
};

// ── Row mapper ─────────────────────────────────────────────────────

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

/** A URL-weighted unit (Mastodon) is uncountable without its weight. */
const toTextLimit = (
	unit: string,
	max: number,
	urlWeight: number | null | undefined,
): TextLimit => {
	const textLimit: TextLimit = { unit, max };
	if (typeof urlWeight === 'number') {
		textLimit.urlWeight = urlWeight;
	}
	return textLimit;
};

const toDestinationLimits = (
	wire: PublishTargetLimits | null | undefined,
): DestinationLimits | null => {
	if (
		!wire ||
		typeof wire.maxImages !== 'number' ||
		typeof wire.maxImageBytes !== 'number' ||
		!wire.textLimits ||
		!wire.acceptedImageContentTypes
	) {
		return null;
	}

	return {
		textLimits: wire.textLimits.flatMap((limit) =>
			limit && typeof limit.unit === 'string' && typeof limit.max === 'number'
				? [toTextLimit(limit.unit, limit.max, limit.urlWeight)]
				: [],
		),
		maxImages: wire.maxImages,
		maxImageBytes: wire.maxImageBytes,
		acceptedImageContentTypes: wire.acceptedImageContentTypes,
		requiresMedia: wire.requiresMedia === true,
		supportsThreads: wire.supportsThreads !== false,
		requiresText: wire.requiresText !== false,
		requiresAltText: wire.requiresAltText === true,
		supportsVideo: wire.supportsVideo === true,
	};
};

const toTenantPublishTarget = (
	item: PublishTargetItem,
): TenantPublishTarget | null => {
	const id = normalizeString(item.id?.toString());

	if (!id || typeof item.provider !== 'string') {
		return null;
	}

	const provider = item.provider.trim();

	// Unknown providers are dropped fail-closed: no checkbox whose publish path
	// does not exist (descriptor table).
	if (!isSupportedProvider(provider)) {
		return null;
	}

	const limits = toDestinationLimits(item.limits);

	return { id, label: item.label ?? null, provider, limits };
};

/** Fail-closed row mapper for `GET /publishing/publish-targets`: a target
 * without an id is dropped rather than rendered as a broken checkbox. */
export const toTenantPublishTargets = (
	data: GetPublishTargetsForTenantResponse | null | undefined,
): TenantPublishTarget[] => {
	const targets: TenantPublishTarget[] = [];

	for (const item of data?.items ?? []) {
		if (item === null) {
			continue;
		}

		const target = toTenantPublishTarget(item);

		if (target) {
			targets.push(target);
		}
	}

	return targets;
};

// ── Declaration (#2766) ────────────────────────────────────────────

export type TenantPublishTargetsQueryVariables = {
	tenantId: string;
	projectId?: string | null;
};

/** The `tenant-publish-targets` family (#2766): the destinations a composer
 * can check, read through the client of the tenant the variables name. */
export const tenantPublishTargetsApi = router(
	['tenant', 'tenant-publish-targets'],
	{
		publishTargets: tenant.query<
			GetPublishTargetsForTenantResponse,
			TenantPublishTargetsQueryVariables
		>({
			resource: 'tenant publish targets',
			fetch: (client, variables) =>
				client.publishing.publishTargets.get(
					variables.projectId
						? { queryParameters: { projectId: variables.projectId } }
						: {},
				),
		}),
	},
);

// ── Invalidation ───────────────────────────────────────────────────

/** Invalidates every project's composer entry for one tenant: `getKey` with
 * only `tenantId` matches the variables object partially, so an entry that
 * also carries `projectId` (null included) is reached too. */
export const invalidateTenantPublishTargets = (
	qc: Pick<QueryClient, 'invalidateQueries'>,
	tenantId: string,
) =>
	qc.invalidateQueries({
		queryKey: tenantPublishTargetsApi.publishTargets.getKey({ tenantId }),
	});
