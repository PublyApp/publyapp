import type { Dispatch, SetStateAction } from 'react';
import type { TenantPostImage } from '~/lib/query/tenant-post-images';
import {
	useAttachPostImageMutation,
	useInvalidatePostImageCaches,
	useRemovePostImageMutation,
	useReorderPostImagesMutation,
	useUpdatePostImageAltMutation,
} from '~/lib/query/tenant-post-images';

import {
	moveItem,
	nextSelectionId,
	type DeferredImageSelection,
} from './_post-image-picker-cards';

type ImageActionsContext = {
	isOnline: boolean;
	postId?: string;
	tenantId?: string;
	segmentId?: string;
	existingImages: TenantPostImage[];
	selections: DeferredImageSelection[];
	onSelect?: (selections: DeferredImageSelection[]) => void;
	altDrafts: Record<string, string>;
	setAltDrafts: Dispatch<SetStateAction<Record<string, string>>>;
	maxImages: number;
	count: number;
	checkOversize: (files: File[]) => { fitting: File[]; tooLarge: string };
	setFailureMessage: (message: string) => void;
	setLimitNotice: (isLimited: boolean) => void;
	showFailure: (error: unknown, action?: 'upload' | 'update') => void;
	attachImage: ReturnType<typeof useAttachPostImageMutation>;
	removeImage: ReturnType<typeof useRemovePostImageMutation>;
	reorderImages: ReturnType<typeof useReorderPostImagesMutation>;
	updateAlt: ReturnType<typeof useUpdatePostImageAltMutation>;
	invalidateCaches: ReturnType<typeof useInvalidatePostImageCaches>;
};

type OnlineActionContext = Pick<
	ImageActionsContext,
	'setFailureMessage' | 'showFailure' | 'invalidateCaches'
>;

/** An image call needs the organisation; the actions only exist once it is known. */
const tenantOf = (ctx: ImageActionsContext): string => {
	if (!ctx.tenantId) {
		throw new Error('No organisation is resolved');
	}
	return ctx.tenantId;
};

const attachFilesInOrder = async (
	ctx: ImageActionsContext,
	files: File[],
): Promise<void> => {
	const [file, ...rest] = files;
	if (!file) {
		return;
	}

	await ctx.attachImage.mutateAsync({
		postId: ctx.postId as string,
		tenantId: tenantOf(ctx),
		file,
		segmentId: ctx.segmentId,
	});
	await attachFilesInOrder(ctx, rest);
};

const runOnlineAction = async (
	ctx: OnlineActionContext,
	action: () => Promise<void>,
): Promise<void> => {
	ctx.setFailureMessage('');
	try {
		await action();
	} catch (error) {
		ctx.showFailure(error);
	} finally {
		ctx.invalidateCaches();
	}
};

/** Files picked in either mode; online attaches them one by one, deferred
 * appends them to the parent-owned selection. */
export const usePostImageUploadActions = (ctx: ImageActionsContext) => {
	const attachOnline = async (files: File[]) => {
		try {
			await attachFilesInOrder(ctx, files);
		} catch (error) {
			ctx.showFailure(error, 'upload');
		} finally {
			ctx.invalidateCaches();
		}
	};

	const handleFiles = async (picked: File[]) => {
		const room = ctx.maxImages - ctx.count;
		ctx.setLimitNotice(picked.length > room);
		const { fitting, tooLarge } = ctx.checkOversize(picked);
		ctx.setFailureMessage(tooLarge);
		const accepted = fitting.slice(0, Math.max(room, 0));
		if (accepted.length === 0) {
			return;
		}

		if (!ctx.isOnline) {
			ctx.onSelect?.([
				...ctx.selections,
				...accepted.map((file) => ({
					id: nextSelectionId(),
					file,
					altText: '',
				})),
			]);
			return;
		}

		await attachOnline(accepted);
	};

	return { handleFiles };
};

/** Remove and reorder, deferred in the parent list or persisted online. */
export const usePostImageReorderActions = (ctx: ImageActionsContext) => {
	const handleRemove = async (index: number) => {
		ctx.setLimitNotice(false);
		if (!ctx.isOnline) {
			ctx.onSelect?.(
				ctx.selections.filter((_, position) => position !== index),
			);
			return;
		}

		const assetId = ctx.existingImages[index]?.id;
		if (!assetId) {
			return;
		}
		await runOnlineAction(ctx, async () => {
			await ctx.removeImage.mutateAsync({
				postId: ctx.postId as string,
				tenantId: tenantOf(ctx),
				assetId,
				segmentId: ctx.segmentId,
			});
		});
	};

	const handleMove = async (from: number, to: number) => {
		const length = ctx.isOnline
			? ctx.existingImages.length
			: ctx.selections.length;
		if (to < 0 || to >= length) {
			return;
		}
		if (!ctx.isOnline) {
			ctx.onSelect?.(moveItem(ctx.selections, from, to));
			return;
		}

		const ids = ctx.existingImages.flatMap((image) =>
			image.id ? [image.id] : [],
		);
		if (ids.length !== ctx.existingImages.length) {
			return;
		}
		await runOnlineAction(ctx, async () => {
			await ctx.reorderImages.mutateAsync({
				postId: ctx.postId as string,
				tenantId: tenantOf(ctx),
				assetIds: moveItem(ids, from, to),
				segmentId: ctx.segmentId,
			});
		});
	};

	return { handleRemove, handleMove };
};

/** Alt text edits: local draft while typing, persisted on commit online. */
export const usePostImageAltActions = (ctx: ImageActionsContext) => {
	const handleAltChange = (index: number, value: string) => {
		if (!ctx.isOnline) {
			ctx.onSelect?.(
				ctx.selections.map((selection, position) =>
					position === index ? { ...selection, altText: value } : selection,
				),
			);
			return;
		}

		const assetId = ctx.existingImages[index]?.id;
		if (assetId) {
			ctx.setAltDrafts((previous) => ({ ...previous, [assetId]: value }));
		}
	};

	const handleAltCommit = async (index: number) => {
		if (!ctx.isOnline) {
			return;
		}

		const image = ctx.existingImages[index];
		const draft = image?.id ? ctx.altDrafts[image.id] : undefined;
		if (!image?.id || draft === undefined) {
			return;
		}
		if (draft.trim() === (image.altText ?? '')) {
			return;
		}

		const assetId = image.id;
		await runOnlineAction(ctx, async () => {
			await ctx.updateAlt.mutateAsync({
				postId: ctx.postId as string,
				tenantId: tenantOf(ctx),
				assetId,
				altText: draft.trim(),
				segmentId: ctx.segmentId,
			});
		});
	};

	return { handleAltChange, handleAltCommit };
};
