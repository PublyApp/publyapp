import {
	isPositiveSafeInteger,
	trimSearchText,
	trimStringOrUndefined,
	type SortOrder,
} from '~/lib/url-state/table-search-params';

type ListPagination =
	| { kind: 'cursor'; cursor?: string | null }
	| { kind: 'page'; pageIndex?: number };

export type ListQueryParameters = Partial<
	Record<'q' | 'sortId' | 'cursor' | 'page' | 'limit', string> & {
		sortOrder: SortOrder;
	}
>;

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

export const toListQueryParameters = ({
	q,
	sortId,
	sortOrder,
	size,
	pagination,
}: ListQueryParameterInput): ListQueryParameters => ({
	q: trimSearchText(q),
	sortId: trimStringOrUndefined(sortId),
	sortOrder,
	...(pagination.kind === 'cursor'
		? { cursor: trimStringOrUndefined(pagination.cursor) }
		: { page: String(normalizePageIndex(pagination.pageIndex) + 1) }),
	limit: isPositiveSafeInteger(size) ? String(size) : undefined,
});
