import {
	hashKey,
	useQueryClient,
	type Query,
	type QueryKey,
} from '@tanstack/react-query';
import type { Middleware } from 'react-query-kit';

/**
 * What a user changes while staying on the same list: its page, sort, search
 * and filters. Every other variable (`tenantId`, `userId`, `roleId`, one added
 * tomorrow) says WHOSE rows these are, so a name missing here costs a skeleton,
 * never a leak.
 */
const VIEW_VARIABLES: ReadonlySet<string> = new Set([
	'q',
	'sortId',
	'sortOrder',
	'cursor',
	'pageIndex',
	'size',
	'limit',
	'access',
	'actions',
	'endDate',
	'externalStateStatus',
	'includeDeleted',
	'isEnabled',
	'isFullAccess',
	'jobType',
	'startDate',
	'status',
	'statuses',
	'type',
	'unknownActor',
]);

type ListVariables = Readonly<Record<string, unknown>>;

const scopeOf = (variables: ListVariables): string =>
	hashKey([
		Object.fromEntries(
			Object.entries(variables).filter(([name]) => !VIEW_VARIABLES.has(name)),
		),
	]);

const isVariables = (variables: unknown): variables is ListVariables =>
	typeof variables === 'object' && variables !== null;

/** A call that names a cursor or a page index pages through a list; a detail,
 * a counter or a chart never does. */
const isPaged = (variables: unknown): variables is ListVariables =>
	isVariables(variables) && ('cursor' in variables || 'pageIndex' in variables);

/** The previous key may name no cursor at all: a route loader warms the first
 * page without one. */
const isSameList = (
	previousKey: QueryKey,
	variables: ListVariables,
): boolean => {
	const previous = previousKey.at(-1);
	return isVariables(previous) && scopeOf(previous) === scopeOf(variables);
};

/**
 * Keeps the rows of a paged list as placeholder data while its next page, sort,
 * search or filter loads. A disabled query loads nothing, so it keeps nothing;
 * a previous query gone from the cache (logout clears it) is never brought back.
 *
 * The function must change with the variables: TanStack Query reuses the
 * placeholder it already shows while the function stays the same, which would
 * carry one organisation's rows into the next one.
 */
export const keepPreviousPage: Middleware = (useNext) =>
	function useKeepPreviousPage(options, client) {
		const queryClient = useQueryClient(client);
		const { variables } = options;
		const isKeeping = options.enabled !== false && isPaged(variables);

		return useNext(
			isKeeping
				? {
						...options,
						placeholderData: (previousData: unknown, previous?: Query) =>
							previous !== undefined &&
							queryClient.getQueryCache().get(previous.queryHash) ===
								previous &&
							isSameList(previous.queryKey, variables)
								? previousData
								: undefined,
					}
				: options,
			client,
		);
	};
