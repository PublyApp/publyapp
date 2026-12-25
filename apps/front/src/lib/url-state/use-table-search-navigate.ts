import { useCallback } from 'react';

export type TableSearchNavigate<TWire> = (options: {
	search: TWire;
	replace: boolean;
	/** The same page stays where it is; only a new page starts at its top. */
	resetScroll: false;
}) => void | Promise<void>;

export const useTableSearchNavigate = <TSearch extends object, TWire>(
	navigate: TableSearchNavigate<TWire>,
	search: TSearch,
	serialize: (next: TSearch) => TWire,
) =>
	useCallback(
		(next: Partial<TSearch>) => {
			void navigate({
				search: serialize({ ...search, ...next }),
				replace: true,
				resetScroll: false,
			});
		},
		[navigate, search, serialize],
	);
