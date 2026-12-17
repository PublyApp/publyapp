import type { TenantPostDetails } from '~/lib/query/tenant-posts';

/** A complete saved post: tests override only what they assert on. */
export const buildTenantPostDetails = (
	overrides: Partial<TenantPostDetails> = {},
): TenantPostDetails => ({
	id: 'post-1',
	body: '',
	projectId: null,
	status: null,
	createdByUserId: null,
	createdAt: null,
	updatedAt: null,
	image: null,
	images: [],
	segments: [],
	publishedSegmentCount: 0,
	...overrides,
});

/** A stored follow-up segment (2..N) with no images. */
export const buildTenantPostSegment = (
	id: string,
	number: number,
): TenantPostDetails['segments'][number] => ({
	id,
	number,
	body: '',
	images: [],
});
