import { useEffect, useState } from 'react';
import { createDebouncer } from '~/components/table/debouncer';

const SEARCH_DEBOUNCE_MS = 300;

/** One page of a role search, whatever query produced it. */
type RolePage<TRow> = {
	rows: TRow[];
	nextCursor: string | null;
};

/** The slice of a page query the picker reads. */
export type RolePageQuery<TRow> = {
	data: RolePage<TRow> | undefined;
	isPending: boolean;
	isError: boolean;
	error: unknown;
	refetch?: () => void;
	isPlaceholderData?: boolean;
};

type Loaded<TRow> = { scope: string; rows: TRow[]; cursor: string };

const mergeById = <TRow extends { id: string }>(
	loaded: TRow[],
	page: TRow[],
): TRow[] => {
	const seen = new Set(loaded.map((row) => row.id));

	return [...loaded, ...page.filter((row) => !seen.has(row.id))];
};

const toStatus = (
	isError: boolean,
	isBusy: boolean,
	isLoadingMore: boolean,
) => {
	if (isError) {
		return 'error';
	}
	if (!isBusy) {
		return 'ready';
	}

	return isLoadingMore ? 'more' : 'pending';
};

/** Search + « load more » state: the host calls its OWN page query with `q` and
 * `cursor`, then reads `view(page)`. A new search restarts at the first page. */
export const useRolePickerState = <TRow extends { id: string }>() => {
	const [search, setSearch] = useState('');
	// The query follows the text once typing pauses (not one request per key).
	const [settled, setSettled] = useState('');
	const trimmed = search.trim();
	useEffect(() => {
		const debouncer = createDebouncer(SEARCH_DEBOUNCE_MS);
		debouncer.schedule(() => setSettled(trimmed));

		return debouncer.cancel;
	}, [trimmed]);
	const [loaded, setLoaded] = useState<Loaded<TRow> | null>(null);
	const base = loaded?.scope === settled ? loaded : null;

	const view = (page: RolePageQuery<TRow>) => {
		const rows = mergeById(base?.rows ?? [], page.data?.rows ?? []);
		const nextCursor = page.data?.nextCursor ?? null;
		const isSettling = trimmed !== settled || page.isPlaceholderData === true;
		// Rows already loaded for this text: the next page is what is loading.
		const isLoadingMore = base !== null && trimmed === settled;
		const status = toStatus(
			page.isError,
			page.isPending || isSettling,
			isLoadingMore,
		);

		return {
			rows,
			status,
			error: page.isError ? page.error : null,
			retry: page.isError ? page.refetch : undefined,
			loadMore:
				nextCursor === null || isSettling
					? undefined
					: () => setLoaded({ scope: settled, rows, cursor: nextCursor }),
		};
	};

	return {
		search,
		setSearch,
		q: settled === '' ? undefined : settled,
		cursor: base?.cursor,
		view,
	};
};
