import { useEffect, useState } from 'react';
import { createDebouncer } from '~/components/table/debouncer';

const SEARCH_DEBOUNCE_MS = 300;

/** `pending`: the typed text is being searched; `more`: the next page loads. */
export type RolePickerStatus = 'pending' | 'more' | 'ready' | 'error';

/** The slice of a page query the picker reads. */
export type RolePageQuery<TRow> = {
	data: { rows: TRow[]; nextCursor: string | null } | undefined;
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
): RolePickerStatus => {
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
		const isTyping = trimmed !== settled;
		const isSettling = isTyping || page.isPlaceholderData === true;
		const isLoadingMore = base !== null && !isTyping;
		// Typing outranks an old error: Enter must not pick from a stale list.
		const status = toStatus(
			page.isError && !isTyping,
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
