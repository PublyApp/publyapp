import {
	isPositiveSafeInteger,
	trimStringOrUndefined,
	type SortOrder,
} from '~/lib/url-state/table-search-params';

/**
 * A list is paginated one of two ways — keyset (`cursor`) or offset
 * (`pageIndex`, 0-based in URL/page state, 1-based on the wire). A named
 * variant instead of a boolean option, so a caller cannot pass both.
 */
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
 * The wire query parameters every server-side list shares: `q`/`sort`/`cursor`
 * trimmed, the page size as `limit`, and either the cursor or the 1-based
 * page. Resource builders spread this and add their own filters.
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
