/**
 * @vitest-environment jsdom
 */
import { act, cleanup, render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
import { afterEach, describe, expect, test } from 'vitest';

import { useFocusAfterRemoval } from './use-focus-after-removal';

afterEach(cleanup);

const Shell = () => {
	const shell = useRef<HTMLDivElement>(null);
	const [rows, setRows] = useState(['a', 'b']);
	useFocusAfterRemoval(
		shell,
		rows.map((id) => ({ id })),
	);
	return (
		<div ref={shell}>
			<input aria-label="search" />
			{rows.map((row) => (
				<button key={row} type="button" onClick={() => setRows(['b'])}>
					{row}
				</button>
			))}
		</div>
	);
};

describe('useFocusAfterRemoval', () => {
	test('focus goes to the search box when the focused row is removed', () => {
		render(<Shell />);
		const row = screen.getByRole('button', { name: 'a' });
		act(() => row.focus());
		act(() => row.click());

		expect(document.activeElement).toBe(screen.getByLabelText('search'));
	});

	test('a focus that left on its own is not taken back', () => {
		render(<Shell />);
		const other = screen.getByRole('button', { name: 'b' });
		act(() => other.focus());
		act(() => other.blur());
		act(() => screen.getByRole('button', { name: 'a' }).click());

		expect(document.activeElement).toBe(document.body);
	});
});
