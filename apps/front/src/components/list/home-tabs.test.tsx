/**
 * @vitest-environment jsdom
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { HomeTabs } from './home-tabs';

afterEach(cleanup);

const tabs = [
	{ key: 'all', label: 'Toutes', count: 11 },
	{ key: 'active', label: 'Actives', count: 8 },
];

describe('HomeTabs', () => {
	test('renders every tab with its count and marks the active one', () => {
		render(
			<HomeTabs
				tabs={tabs}
				current="all"
				label="Organisations"
				onPick={vi.fn<(key: string) => void>()}
			/>,
		);

		expect(screen.getByRole('tab', { name: /Toutes/ }).textContent).toContain(
			'11',
		);
		const active = screen.getByRole('tab', { name: /Actives/ });
		expect(active.textContent).toContain('8');
		expect(active.getAttribute('aria-selected')).toBe('false');
		expect(
			screen.getByRole('tab', { name: /Toutes/ }).getAttribute('aria-selected'),
		).toBe('true');
	});

	test('reports a tab pick', () => {
		const onPick = vi.fn<(key: string) => void>();
		render(
			<HomeTabs
				tabs={tabs}
				current="all"
				label="Organisations"
				onPick={onPick}
			/>,
		);
		fireEvent.click(screen.getByRole('tab', { name: /Actives/ }));
		expect(onPick).toHaveBeenCalledWith('active');
	});

	test('shows « — » when the API offers no tab count', () => {
		render(
			<HomeTabs
				tabs={[{ key: 'all', label: 'Toutes', count: null }]}
				current="all"
				label="Organisations"
				onPick={vi.fn<(key: string) => void>()}
			/>,
		);
		expect(screen.getByRole('tab', { name: /Toutes/ }).textContent).toContain(
			'—',
		);
	});

	test('pins under the topbar on both breakpoints via the page-pad variable', () => {
		render(
			<HomeTabs
				tabs={tabs}
				current="all"
				label="Organisations"
				onPick={vi.fn<(key: string) => void>()}
			/>,
		);
		const nav = screen.getByRole('tablist', { name: 'Organisations' });
		expect(nav.className).toContain('top-[calc(var(--page-pad-top)*-1)]');
		expect(nav.className).not.toContain('top-0');
	});
});
