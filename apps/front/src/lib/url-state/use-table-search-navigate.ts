import { useCallback, useRef } from 'react';

export type TableSearchNavigate<TWire> = (options: {
	search: TWire;
	replace: boolean;
	/** The same page stays where it is; only a new page starts at its top. */
	resetScroll: false;
}) => void | Promise<void>;

/**
 * Several patches made before the address catches up (clearing the search and
 * the filters together) are merged into one: each write starts from the
 * address the screen last rendered, so a later one would undo an earlier one.
 */
export const useTableSearchNavigate = <TSearch extends object, TWire>(
	navigate: TableSearchNavigate<TWire>,
	search: TSearch,
	serialize: (next: TSearch) => TWire,
) => {
	// Patches belong to the address they started from: once it changes, they
	// are done.
	const pending = useRef<{ from: TSearch; patch: Partial<TSearch> } | null>(
		null,
	);
	return useCallback(
		(next: Partial<TSearch>) => {
			const patch =
				pending.current?.from === search
					? { ...pending.current.patch, ...next }
					: next;
			pending.current = { from: search, patch };
			void navigate({
				search: serialize({ ...search, ...patch }),
				replace: true,
				resetScroll: false,
			});
		},
		[navigate, search, serialize],
	);
};
