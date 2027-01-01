import { IconSearch, IconX } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDelayedAddressWrite } from '~/components/table/use-delayed-address-write';
import { SEARCH_MAX_LENGTH } from '~/lib/url-state/table-search-params';

/** How long the text rests before it reaches the URL (and the list). */
export const SEARCH_DELAY_MS = 200;

/**
 * A list page's text search (Shopkart OS `search-field.tsx`). The field
 * answers every key at once; `onSearch` follows once typing rests for
 * `delayMs` (the caller writes it to the URL). A `q` the field did not write
 * (a back button, a link) replaces the text.
 */
export const SearchField = ({
	q,
	onSearch,
	placeholder,
	ariaLabel,
	testId,
	disabled,
	delayMs = SEARCH_DELAY_MS,
	resetKey = 0,
}: {
	q: string;
	onSearch: (q: string | undefined) => void;
	placeholder: string;
	ariaLabel?: string;
	/** Follows the DataTable `${testId}-search` convention. */
	testId?: string;
	disabled?: boolean;
	delayMs?: number;
	/** A new value drops the typing still waiting (a Clear made elsewhere). */
	resetKey?: number;
}) => {
	const { t } = useTranslation('common');
	const [text, setText] = useState(q);
	const [seen, setSeen] = useState(q);
	const [written, setWritten] = useState(q);
	const [seenReset, setSeenReset] = useState(resetKey);
	// Bumped whenever the address, not the keyboard, sets the text.
	const [epoch, setEpoch] = useState(0);

	if (q !== seen || resetKey !== seenReset) {
		const fromAddress = q !== written || resetKey !== seenReset;
		setSeen(q);
		setSeenReset(resetKey);
		if (fromAddress) {
			setText(q);
			setWritten(q);
			setEpoch((value) => value + 1);
		}
	}

	const inputRef = useRef<HTMLInputElement>(null);
	// The address catches up later, or not at all (another page opened): the
	// box then shows the address again.
	const latestQ = useRef(q);
	useEffect(() => {
		latestQ.current = q;
	}, [q]);
	const delayedWrite = useDelayedAddressWrite(delayMs, () => {
		setText(latestQ.current);
		setWritten(latestQ.current);
	});
	// The timer fires later: it must call the latest `onSearch`, whose address
	// may have changed (a sort or filter picked meanwhile).
	const latestOnSearch = useRef(onSearch);
	useEffect(() => {
		latestOnSearch.current = onSearch;
	}, [onSearch]);
	// A text the address replaced (Clear, back) drops the typing still waiting:
	// the timer commits only if no such replacement came after the keystroke.
	const latestEpoch = useRef(epoch);
	useEffect(() => {
		latestEpoch.current = epoch;
	}, [epoch]);

	const onChange = (value: string) => {
		setText(value);
		const base = latestEpoch.current;
		delayedWrite.schedule(() => {
			if (latestEpoch.current !== base) {
				return;
			}
			setWritten(value);
			latestOnSearch.current(value.length > 0 ? value : undefined);
		});
	};

	const clear = () => {
		delayedWrite.cancel();
		setText('');
		setWritten('');
		onSearch(undefined);
		inputRef.current?.focus();
	};

	return (
		<div className="relative max-w-[448px] flex-[1_1_300px]">
			<IconSearch
				aria-hidden="true"
				className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
			/>
			<input
				ref={inputRef}
				type="search"
				maxLength={SEARCH_MAX_LENGTH}
				value={text}
				onChange={(event) => onChange(event.target.value)}
				placeholder={placeholder}
				aria-label={ariaLabel ?? placeholder}
				data-testid={testId}
				disabled={disabled}
				className={`publy-search-input h-11 w-full rounded-[var(--publy-radius-control)] border border-transparent bg-background pl-9 text-sm shadow-[var(--effect-raised-control)] outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-60 md:h-10 ${text.length > 0 ? 'pr-9' : 'pr-3'}`}
			/>
			{text.length > 0 ? (
				<button
					type="button"
					aria-label={t('clear-search')}
					disabled={disabled}
					className="absolute top-1/2 right-2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-[var(--publy-radius-sm)] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
					onClick={clear}
				>
					<IconX aria-hidden="true" className="size-[18px]" />
				</button>
			) : null}
		</div>
	);
};
