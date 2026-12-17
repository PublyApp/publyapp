import { useEffect, useState } from 'react';
import { createDebouncer } from '~/components/table/debouncer';

/** How long typing must pause before the server is asked (the table search's). */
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
	/** Re-runs the failed request. */
	refetch?: () => void;
	/** True while the previous page is shown in place of the one loading. */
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

/**
 * The search + « Charger plus » state of a role picker. The host calls its OWN
 * page query with `q` and `cursor` (so each side keeps its query, its cache key
 * and its route preload), then reads the picker's view with `view(page)`.
 * A new search starts again from the first page; « load more » keeps the rows
 * already shown and appends the next page.
 */
export const useRolePickerState = <TRow extends { id: string }>() => {
	const [search, setSearch] = useState('');
	// Typing never fires a request per keystroke: the query follows the text once
	// typing pauses, and a pending run is dropped by the next keystroke.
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
		let status: 'pending' | 'ready' | 'error' = 'ready';
		if (page.isError) {
			status = 'error';
		} else if (page.isPending || isSettling) {
			status = 'pending';
		}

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
