import { useCallback } from 'react';

export type TableSearchNavigate<TWire> = (options: {
	search: TWire;
	replace: boolean;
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
			});
		},
		[navigate, search, serialize],
	);
