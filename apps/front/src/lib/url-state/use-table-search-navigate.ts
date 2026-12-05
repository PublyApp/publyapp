import { useCallback } from 'react';

/**
 * A route's own `navigate` (from `Route.useNavigate()`), narrowed to the one
 * call this hook makes. Route modules whose `navigate` cannot be narrowed
 * structurally pass a one-line typed adapter instead.
 */
export type TableSearchNavigate<TWire> = (options: {
	search: TWire;
	replace: boolean;
}) => void | Promise<void>;

/**
 * The one URL writer every server-side list page shares: merge a partial
 * table-search update into the current search, serialize it for the route,
 * and replace the history entry — a filter change must not add a Back step.
 */
export const useTableSearchNavigate = <TSearch extends object, TWire>(
	navigate: TableSearchNavigate<TWire>,
	search: TSearch,
	serialize: (next: TSearch) => TWire,
): ((next: Partial<TSearch>) => void) =>
	useCallback(
		(next: Partial<TSearch>) => {
			void navigate({
				search: serialize({ ...search, ...next }),
				replace: true,
			});
		},
		[navigate, search, serialize],
	);
