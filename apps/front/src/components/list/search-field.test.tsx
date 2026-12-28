/**
 * @vitest-environment jsdom
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { SEARCH_MAX_LENGTH } from '~/lib/url-state/table-search-params';

import { SEARCH_DELAY_MS, SearchField } from './search-field';

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

describe('SearchField', () => {
	test('debounces the search once typing rests', () => {
		const onSearch = vi.fn<(q: string | undefined) => void>();
		render(<SearchField q="" onSearch={onSearch} placeholder="Rechercher" />);

		const input = screen.getByRole('searchbox');
		fireEvent.change(input, { target: { value: 'acme' } });
		expect(onSearch).not.toHaveBeenCalled();

		vi.advanceTimersByTime(SEARCH_DELAY_MS);
		expect(onSearch).toHaveBeenCalledWith('acme');
	});

	test('stops at the API limit', () => {
		render(
			<SearchField
				q=""
				onSearch={vi.fn<(q: string | undefined) => void>()}
				placeholder="Rechercher"
			/>,
		);
		expect(
			screen.getByPlaceholderText('Rechercher').getAttribute('maxlength'),
		).toBe(String(SEARCH_MAX_LENGTH));
	});

	test('an external q replaces the text', () => {
		const { rerender } = render(
			<SearchField
				q=""
				onSearch={vi.fn<(q: string | undefined) => void>()}
				placeholder="Rechercher"
			/>,
		);
		rerender(
			<SearchField
				q="globex"
				onSearch={vi.fn<(q: string | undefined) => void>()}
				placeholder="Rechercher"
			/>,
		);
		expect((screen.getByRole('searchbox') as HTMLInputElement).value).toBe(
			'globex',
		);
	});

	test('a text typed just before the address was cleared does not come back', () => {
		const onSearch = vi.fn<(q: string | undefined) => void>();
		const { rerender } = render(
			<SearchField q="zzz" onSearch={onSearch} placeholder="Rechercher" />,
		);
		fireEvent.change(screen.getByRole('searchbox'), {
			target: { value: 'zzza' },
		});
		rerender(<SearchField q="" onSearch={onSearch} placeholder="Rechercher" />);
		vi.advanceTimersByTime(SEARCH_DELAY_MS * 2);
		expect(onSearch).not.toHaveBeenCalled();
		expect((screen.getByRole('searchbox') as HTMLInputElement).value).toBe('');
	});

	test('a text typed before a Clear made elsewhere is dropped when only a filter narrowed the list', () => {
		const onSearch = vi.fn<(q: string | undefined) => void>();
		const { rerender } = render(
			<SearchField q="" onSearch={onSearch} placeholder="Rechercher" />,
		);
		fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'a' } });
		rerender(
			<SearchField
				q=""
				resetKey={1}
				onSearch={onSearch}
				placeholder="Rechercher"
			/>,
		);
		vi.advanceTimersByTime(SEARCH_DELAY_MS * 2);
		expect(onSearch).not.toHaveBeenCalled();
		expect((screen.getByRole('searchbox') as HTMLInputElement).value).toBe('');
	});

	test('clearing reports undefined', () => {
		const onSearch = vi.fn<(q: string | undefined) => void>();
		render(
			<SearchField q="acme" onSearch={onSearch} placeholder="Rechercher" />,
		);
		fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } });
		vi.advanceTimersByTime(SEARCH_DELAY_MS);
		expect(onSearch).toHaveBeenCalledWith(undefined);
	});

	test('the clear control empties the field, reports at once and refocuses it', () => {
		const onSearch = vi.fn<(q: string | undefined) => void>();
		render(
			<SearchField q="acme" onSearch={onSearch} placeholder="Rechercher" />,
		);

		fireEvent.click(screen.getByRole('button', { name: 'clear-search' }));

		expect(onSearch).toHaveBeenCalledWith(undefined);
		const input = screen.getByRole('searchbox') as HTMLInputElement;
		expect(input.value).toBe('');
		expect(document.activeElement).toBe(input);
	});

	test('no clear control while the field is empty', () => {
		render(
			<SearchField
				q=""
				onSearch={vi.fn<(q: string | undefined) => void>()}
				placeholder="Rechercher"
			/>,
		);
		expect(screen.queryByRole('button', { name: 'clear-search' })).toBeNull();
	});

	test('the timer calls the latest onSearch, not the one of the keystroke', () => {
		const first = vi.fn<(q: string | undefined) => void>();
		const latest = vi.fn<(q: string | undefined) => void>();
		const { rerender } = render(
			<SearchField q="" onSearch={first} placeholder="Rechercher" />,
		);

		fireEvent.change(screen.getByRole('searchbox'), {
			target: { value: 'acme' },
		});
		// A sort or filter is picked before the timer fires: the address moved.
		rerender(<SearchField q="" onSearch={latest} placeholder="Rechercher" />);
		vi.advanceTimersByTime(SEARCH_DELAY_MS);

		expect(first).not.toHaveBeenCalled();
		expect(latest).toHaveBeenCalledWith('acme');
	});
});
