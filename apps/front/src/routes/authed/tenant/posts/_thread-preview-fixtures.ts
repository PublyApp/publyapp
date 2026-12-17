import type { SelectedDestination } from './_use-publish-selection';

/**
 * The destination limits shared by the thread-preview suites: one grapheme
 * text limit, the given image count, a 1 MB byte cap and PNG only.
 */
export const destinationLimits = (
	max: number,
	maxImages: number,
): SelectedDestination['limits'] => ({
	textLimits: [{ unit: 'graphemes', max }],
	maxImages,
	maxImageBytes: 1_000_000,
	acceptedImageContentTypes: ['image/png'],
});
