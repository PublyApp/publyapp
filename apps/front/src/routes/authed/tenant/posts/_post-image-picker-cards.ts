import type { TenantPostImage } from '~/lib/query/tenant-post-images';

export type DeferredImageSelection = {
	/** Stable key for the card; assigned by the picker. */
	id: string;
	/** The follow-up segment (its composer key) the image belongs to; absent
	 * for the post's own images. The parent stamps it (see
	 * `_deferred-images.ts`); the picker never reads it. */
	segmentKey?: string;
	file: File;
	altText: string;
	/** Set by the parent once the file is attached, so a retry after a failed
	 * alt-text step resumes instead of attaching the file twice. */
	attachedAssetId?: string;
};

export type PickerCard = {
	key: string;
	url: string | null;
	file: File | null;
	altText: string;
	/** Why the image cannot be published as it is; empty = none. */
	error: string;
};

let deferredSelectionCounter = 0;

export const nextSelectionId = (): string => {
	deferredSelectionCounter += 1;
	return `deferred-image-${deferredSelectionCounter}`;
};

export const onlineCards = (
	images: TenantPostImage[],
	altDrafts: Record<string, string>,
): PickerCard[] =>
	images.map((image) => ({
		key: image.id ?? image.url,
		url: image.url,
		file: null,
		altText:
			(image.id ? altDrafts[image.id] : undefined) ?? image.altText ?? '',
		error: '',
	}));

/** A stricter destination chosen later can leave a queued file above the cap:
 * it stays, marked, never hidden or dropped. */
export const deferredCards = (
	selections: DeferredImageSelection[],
	oversizeError: (file: File) => string,
): PickerCard[] =>
	selections.map((selection) => ({
		key: selection.id,
		url: null,
		file: selection.file,
		altText: selection.altText,
		error: oversizeError(selection.file),
	}));

export const moveItem = <T>(items: T[], from: number, to: number): T[] => {
	if (to < 0 || to >= items.length) {
		return items;
	}

	const next = [...items];
	const [moved] = next.splice(from, 1);
	if (moved === undefined) {
		return items;
	}
	next.splice(to, 0, moved);
	return next;
};

export const getImagePickerFlags = ({
	limits,
	maxImages,
	count,
	limitNotice,
}: {
	limits: { acceptedImageContentTypes: string[] } | null;
	maxImages: number;
	count: number;
	limitNotice: boolean;
}) => ({
	capImages: Number.isFinite(maxImages) ? maxImages : null,
	isFull: count >= maxImages,
	// A destination that cannot carry images yet advertises a cap of 0.
	textOnly: maxImages === 0,
	limitReached: limitNotice && count > 0,
	hasNoCommonType:
		limits !== null && limits.acceptedImageContentTypes.length === 0,
});
