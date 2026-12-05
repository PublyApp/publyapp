import { useCallback } from 'react';

/** A route's `navigate`, narrowed to the one call this hook makes. */
export type TableSearchNavigate<TWire> = (options: {
	search: TWire;
	replace: boolean;
}) => void | Promise<void>;

/** Merge a partial table-search update, serialize, replace history. */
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
