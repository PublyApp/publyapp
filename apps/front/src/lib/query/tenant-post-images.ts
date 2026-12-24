import {
	MultipartBody,
	createUntypedArray,
	createUntypedString,
} from '@microsoft/kiota-abstractions';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'react-query-kit';

import type { ApiClient } from '@org/client-ts/apiClient';
import type { PostImageAttached } from '@org/client-ts/models/index';

import { tenant } from './kit';
import { tenantPostsApi } from './tenant-posts';

/** The image read model is a pure projection of what the post read model
 * carries, so it lives in its own module: `tenant-posts` can import it without
 * a cycle back into the mutations declared here, and the picker keeps finding
 * the type and the mappers in this one image module. */
export type { TenantPostImage } from './tenant-post-image-model';
export {
	toTenantPostImage,
	toTenantPostImages,
} from './tenant-post-image-model';

type AttachPostImageInput = {
	postId: string;
	/** Scopes the tenant API client (X-Tenant-Id); required by the factory. */
	tenantId: string;
	file: File;
	/** A follow-up segment's stored id: the image belongs to that segment, not
	 * to the post's own list (#2181). */
	segmentId?: string;
};

/** Which image list a call addresses: the post's own, or a follow-up
 * segment's. Both expose the same routes. */
type ImageScope = { postId: string; segmentId?: string };

const imagesOf = (client: ApiClient, { postId, segmentId }: ImageScope) =>
	segmentId === undefined
		? client.posts.byPostId(postId).images
		: client.posts.byPostId(postId).segments.bySegmentId(segmentId).images;

/** Multipart builders touch only the file bytes; postId/tenantId are
 * transport concerns owned by the mutation declarations. */
const buildMultipart = async (input: {
	file: File;
}): Promise<MultipartBody> => {
	const body = new MultipartBody();
	const content = new Uint8Array(await input.file.arrayBuffer());
	body.addOrReplacePart(
		'file',
		input.file.type || 'application/octet-stream',
		content,
		undefined,
		input.file.name,
	);

	return body;
};

/** Builds the reorder body: every image id of the post, in the new order. */
export const buildReorderPostImagesBody = (assetIds: string[]) => ({
	assetIds: createUntypedArray(assetIds.map((id) => createUntypedString(id))),
});

/**
 * The image mutations of the `tenant-posts` family (#2766). The family root
 * comes from `tenantPostsApi.getKey()`, so the family is spelled once and
 * this second declaration cannot drift from the reads and the invalidations.
 * The picker owns the errors inline: no success toast, no global handler.
 */
export const tenantPostImagesApi = router(tenantPostsApi.getKey(), {
	attach: tenant.mutation<PostImageAttached | undefined, AttachPostImageInput>({
		run: async (client, variables) => {
			const body = await buildMultipart({ file: variables.file });
			if (variables.segmentId !== undefined) {
				return client.posts
					.byPostId(variables.postId)
					.segments.bySegmentId(variables.segmentId)
					.images.post(body);
			}
			return client.posts.byPostId(variables.postId).image.post(body);
		},
		meta: { silentSuccess: true, skipGlobalErrorHandler: true },
	}),
	remove: tenant.mutation<
		unknown,
		{ postId: string; tenantId: string; assetId: string; segmentId?: string }
	>({
		run: async (client, variables) =>
			imagesOf(client, variables).byAssetId(variables.assetId).delete(),
		meta: { silentSuccess: true, skipGlobalErrorHandler: true },
	}),
	alt: tenant.mutation<
		unknown,
		{
			postId: string;
			tenantId: string;
			assetId: string;
			altText: string;
			segmentId?: string;
		}
	>({
		run: async (client, variables) =>
			imagesOf(client, variables)
				.byAssetId(variables.assetId)
				.patch({ altText: createUntypedString(variables.altText) }),
		meta: { silentSuccess: true, skipGlobalErrorHandler: true },
	}),
	reorder: tenant.mutation<
		unknown,
		{ postId: string; tenantId: string; assetIds: string[]; segmentId?: string }
	>({
		run: async (client, variables) =>
			imagesOf(client, variables).order.patch(
				buildReorderPostImagesBody(variables.assetIds),
			),
		meta: { silentSuccess: true, skipGlobalErrorHandler: true },
	}),
});

export const useAttachPostImageMutation = () =>
	tenantPostImagesApi.attach.useMutation();

// ── Remove one image (DELETE by asset id) ──────────────────────────

export const useRemovePostImageMutation = () =>
	tenantPostImagesApi.remove.useMutation();

// ── Alt text (PATCH one image by asset id) ─────────────────────────

export const useUpdatePostImageAltMutation = () =>
	tenantPostImagesApi.alt.useMutation();

// ── Reorder (PATCH the full id list in the wanted order) ───────────

export const useReorderPostImagesMutation = () =>
	tenantPostImagesApi.reorder.useMutation();

// ── Invalidation ───────────────────────────────────────────────────

/** Returns a callback invalidating every tenant post query (list + details)
 * after an image attach/remove/alt edit, so previews refetch the fresh
 * projection. Prefix matching intentionally spans tenants: image mutations
 * are rare and correctness beats narrow cache surgery here. */
export const useInvalidatePostImageCaches = () => {
	const queryClient = useQueryClient();

	return () => {
		void queryClient.invalidateQueries({ queryKey: tenantPostsApi.getKey() });
	};
};
