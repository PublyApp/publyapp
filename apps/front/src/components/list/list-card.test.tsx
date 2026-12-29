/**
 * @vitest-environment jsdom
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { ListCard, ListCards } from './list-card';

afterEach(cleanup);

describe('ListCard', () => {
	test('renders the header, title and foot and opens the row', () => {
		const onOpen = vi.fn<() => void>();
		render(
			<ListCard
				onOpen={onOpen}
				openLabel="Ouvrir Acme"
				code="42"
				end="24/10"
				title="Acme"
				sub="12 membres"
			>
				<span>4 projets</span>
			</ListCard>,
		);

		expect(screen.getByText('42')).toBeTruthy();
		expect(screen.getByText('Acme')).toBeTruthy();
		expect(screen.getByText('12 membres')).toBeTruthy();
		fireEvent.click(screen.getByRole('link', { name: 'Ouvrir Acme' }));
		expect(onOpen).toHaveBeenCalledTimes(1);
	});

	test('a card with no open handler offers no open affordance', () => {
		const { container } = render(
			<ListCard openLabel="Ouvrir Acme" title="Acme" sub="12 membres" />,
		);

		expect(screen.queryByRole('link')).toBeNull();
		expect(screen.getByText('Acme')).toBeTruthy();
		const root = container.firstElementChild as HTMLElement;
		expect(root.getAttribute('tabindex')).toBeNull();
		expect(root.className).not.toContain('cursor-pointer');
	});

	test('shows the e-mail once when the code repeats the sub line', () => {
		render(
			<ListCard
				onOpen={vi.fn<() => void>()}
				openLabel="Ouvrir Demo Staff 6"
				code="demo.staff6@example.com"
				title="Demo Staff 6"
				sub="demo.staff6@example.com"
			/>,
		);

		expect(screen.getAllByText('demo.staff6@example.com')).toHaveLength(1);
	});

	test('a card with no code, badge or end has no empty header strip', () => {
		const { container, rerender } = render(
			<ListCard openLabel="Open" title="Acme" />,
		);
		const bare = container.firstElementChild as HTMLElement;
		expect(bare.children).toHaveLength(1);

		rerender(<ListCard openLabel="Open" title="Acme" badges={<i>Active</i>} />);
		expect((container.firstElementChild as HTMLElement).children).toHaveLength(
			2,
		);
	});

	test('renders a card with no code', () => {
		render(
			<ListCard
				onOpen={vi.fn<() => void>()}
				openLabel="Ouvrir Demo Staff 6"
				title="Demo Staff 6"
				sub="demo.staff6@example.com"
			/>,
		);

		expect(screen.getByText('Demo Staff 6')).toBeTruthy();
		expect(screen.getByText('demo.staff6@example.com')).toBeTruthy();
	});

	test('ListCards shows the empty content without rows', () => {
		render(
			<ListCards count={0} empty={<p>Aucune organisation</p>}>
				{null}
			</ListCards>,
		);
		expect(screen.getByText('Aucune organisation')).toBeTruthy();
	});
});
