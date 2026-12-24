import type { QueryClient } from '@tanstack/react-query';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'react-query-kit';
import type {
	RenditionOverrides,
	WireOverrides,
} from '~/lib/publishing/destination-overrides';
import { toRenditionBody } from '~/lib/query/publication-wire';
import { invalidateTenantPublications } from '~/lib/query/tenant-publications';
import { invalidateTenantScheduledPublications } from '~/lib/query/tenant-scheduled-publications';

import type { RenditionResponse } from '@org/client-ts/models/index';

import { tenant } from './kit';

/** A publication's stored per-destination overrides (#2172). */
export type TenantPublicationRendition = {
	publicationId: string;
	customized: boolean;
	overrides: RenditionOverrides;
};

/** Fail-closed mapper for `GET /posts/publications/{id}/rendition`. */
export const toTenantPublicationRendition = (
	data: RenditionResponse | null | undefined,
): TenantPublicationRendition | null => {
	const publicationId = data?.publicationId?.toString();
	if (!publicationId) {
		return null;
	}

	const segments = (data?.segments ?? []).flatMap((segment) =>
		typeof segment.position === 'number' && typeof segment.text === 'string'
			? [{ position: segment.position, text: segment.text }]
			: [],
	);
	const assetIds = data?.media?.assetIds?.map((id) => id.toString()) ?? null;
	const altTexts = (data?.media?.altTexts ?? []).flatMap((alt) =>
		alt.assetId && typeof alt.altText === 'string'
			? [{ assetId: alt.assetId.toString(), altText: alt.altText }]
			: [],
	);

	return {
		publicationId,
		customized: data?.customized ?? false,
		overrides: {
			segments,
			// The API sends `media: null` for a destination that inherits the post's
			// images, but Kiota deserializes a null object field to an EMPTY object,
			// never to null. So a media override is read from its content: a stored
			// image list or alt texts. Anything else inherits (and is never sent).
			media:
				assetIds === null && altTexts.length === 0
					? null
					: { assetIds, altTexts },
		},
	};
};

export type TenantPublicationRenditionQueryVariables = {
	tenantId: string;
	publicationId: string;
};

export type SavePublicationRenditionVariables = {
	tenantId: string;
	publicationId: string;
	overrides: WireOverrides | null;
};

/**
 * The `tenant-publication-rendition` family (#2766): a publication's stored
 * overrides and the two writes that replace or reset them.
 */
export const tenantPublicationRenditionsApi = router(
	['tenant', 'tenant-publication-rendition'],
	{
		rendition: tenant.query<
			RenditionResponse,
			TenantPublicationRenditionQueryVariables
		>({
			resource: 'publication rendition',
			fetch: (client, variables) =>
				client.posts.publications
					.byPublicationId(variables.publicationId)
					.rendition.get(),
		}),
		/** `PUT /posts/publications/{id}/rendition`: replaces ALL of the
		 * destination's overrides. The editor owns the feedback (inline failure
		 * and saved note), so a 409 locked or a 422 naming the destination stays
		 * next to the form. */
		save: tenant.mutation<unknown, SavePublicationRenditionVariables>({
			run: (client, variables) =>
				client.posts.publications
					.byPublicationId(variables.publicationId)
					.rendition.put(toRenditionBody(variables.overrides)),
			meta: { silentSuccess: true, skipGlobalErrorHandler: true },
		}),
		/** `DELETE /posts/publications/{id}/rendition`: "Reset to shared". Like
		 * Save, the editor owns the feedback (inline note or failure). */
		reset: tenant.mutation<unknown, TenantPublicationRenditionQueryVariables>({
			run: (client, variables) =>
				client.posts.publications
					.byPublicationId(variables.publicationId)
					.rendition.delete(),
			meta: { silentSuccess: true, skipGlobalErrorHandler: true },
		}),
	},
);

/**
 * Customizing a destination changes the rendition itself, the `customized`
 * flag on its queue/calendar and history rows, and (for a reset) nothing
 * else: refresh all three families (#359 line + lists).
 */
export const invalidateTenantPublicationRenditions = async (
	qc: Pick<QueryClient, 'invalidateQueries'>,
	tenantId: string,
): Promise<void> => {
	await qc.invalidateQueries({
		queryKey: tenantPublicationRenditionsApi.rendition.getKey({ tenantId }),
	});
	await invalidateTenantScheduledPublications(qc, tenantId);
	await invalidateTenantPublications(qc, tenantId);
};

export const useSavePublicationRenditionMutation = () => {
	const queryClient = useQueryClient();

	return tenantPublicationRenditionsApi.save.useMutation({
		onSuccess: (_data, variables) =>
			invalidateTenantPublicationRenditions(queryClient, variables.tenantId),
	});
};

export const useResetPublicationRenditionMutation = () => {
	const queryClient = useQueryClient();

	return tenantPublicationRenditionsApi.reset.useMutation({
		onSuccess: (_data, variables) =>
			invalidateTenantPublicationRenditions(queryClient, variables.tenantId),
	});
};
