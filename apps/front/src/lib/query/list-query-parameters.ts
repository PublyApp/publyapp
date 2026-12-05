import {
	isPositiveSafeInteger,
	trimStringOrUndefined,
	type SortOrder,
} from '~/lib/url-state/table-search-params';

/** Keyset (`cursor`) or offset (`pageIndex`, 0-based locally, 1-based on the wire). */
export type ListPagination =
	| { kind: 'cursor'; cursor?: string | null }
	| { kind: 'page'; pageIndex?: number };

export type ListQueryParameters = {
	q?: string;
	sortId?: string;
	sortOrder?: SortOrder;
	cursor?: string;
	page?: string;
	limit?: string;
};

export type ListQueryParameterInput = {
	q?: string | null;
	sortId?: string | null;
	sortOrder?: SortOrder;
	size?: number;
	pagination: ListPagination;
};

const normalizePageIndex = (value: number | undefined): number =>
	typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
		? value
		: 0;

/**
 * The wire query parameters every server-side list shares: trimmed
 * `q`/`sort`/`cursor`, `limit`, and the page or cursor.
 */
export const toListQueryParameters = ({
	q,
	sortId,
	sortOrder,
	size,
	pagination,
}: ListQueryParameterInput): ListQueryParameters => ({
	q: trimStringOrUndefined(q),
	sortId: trimStringOrUndefined(sortId),
	sortOrder,
	...(pagination.kind === 'cursor'
		? { cursor: trimStringOrUndefined(pagination.cursor) }
		: { page: String(normalizePageIndex(pagination.pageIndex) + 1) }),
	limit: isPositiveSafeInteger(size) ? String(size) : undefined,
});
