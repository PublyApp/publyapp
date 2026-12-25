/**
 * @vitest-environment jsdom
 */
import { IconCircleDashed } from '@tabler/icons-react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, unknown>) => {
			let text = key;
			for (const [name, value] of Object.entries(options ?? {})) {
				text = text.replaceAll(`{{${name}}}`, String(value));
			}
			return text;
		},
	}),
}));

import { FilterChips, FilterMenu } from './filter-menu';
import type { ListFilter } from './list-types';

beforeAll(() => {
	Object.defineProperty(window, 'innerWidth', {
		configurable: true,
		value: 1024,
	});
});

afterEach(cleanup);

type Row = { id: string; status: string };
const filters: ListFilter<Row>[] = [
	{
		key: 'status',
		label: 'Statuts',
		icon: IconCircleDashed,
		panel: true,
		choices: [
			{ value: 'active', label: 'Active' },
			{ value: 'pending', label: 'En attente' },
		],
		valueOf: (row) => row.status,
	},
];

describe('FilterMenu', () => {
	test('names the trigger with its visible « Filtres 1 » label first (WCAG 2.5.3)', () => {
		render(
			<FilterMenu
				filters={filters}
				active={{ status: ['active'] }}
				counts={{ status: { active: 3, pending: 1 } }}
				onToggle={vi.fn<(key: string, value: string) => void>()}
				onClear={vi.fn<(key: string) => void>()}
			/>,
		);

		const trigger = screen.getByRole('button', { name: /^list-filters 1/ });
		expect(trigger.textContent).toContain('list-filters');
		expect(trigger.getAttribute('aria-label')).toBe(
			'list-filters 1 — list-filter-active',
		);
	});

	test('opens the categories and reports a toggle', () => {
		const onToggle = vi.fn<(key: string, value: string) => void>();
		render(
			<FilterMenu
				filters={filters}
				active={{}}
				counts={{ status: { active: 3, pending: 1 } }}
				onToggle={onToggle}
				onClear={vi.fn<(key: string) => void>()}
			/>,
		);

		fireEvent.click(screen.getByRole('button', { name: /list-filters/ }));
		expect(screen.getByText('Statuts')).toBeTruthy();
		expect(screen.getByText('3')).toBeTruthy();
		fireEvent.click(screen.getByRole('checkbox', { name: 'Active' }));
		expect(onToggle).toHaveBeenCalledWith('status', 'active');
	});

	test('names its panel, and the phone sheet, « list-filters »', () => {
		const props = {
			filters,
			active: {},
			counts: {},
			onToggle: vi.fn<(key: string, value: string) => void>(),
			onClear: vi.fn<(key: string) => void>(),
		};
		const { unmount } = render(<FilterMenu {...props} />);
		fireEvent.click(screen.getByRole('button', { name: /list-filters/ }));
		expect(screen.getByRole('dialog', { name: 'list-filters' })).toBeTruthy();
		unmount();

		const original = window.matchMedia;
		window.matchMedia = (query) => ({
			matches: false,
			media: query,
			onchange: null,
			addEventListener: () => undefined,
			removeEventListener: () => undefined,
			dispatchEvent: () => false,
		});
		try {
			render(<FilterMenu {...props} />);
			fireEvent.click(screen.getByRole('button', { name: /list-filters/ }));
			expect(screen.getByRole('dialog', { name: 'list-filters' })).toBeTruthy();
		} finally {
			window.matchMedia = original;
		}
	});
});

describe('FilterChips', () => {
	test('renders one removable chip per active value and clears all from two', () => {
		const onToggle = vi.fn<(key: string, value: string) => void>();
		const onClearAll = vi.fn<() => void>();
		render(
			<FilterChips
				filters={filters}
				active={{ status: ['active', 'pending'] }}
				onToggle={onToggle}
				onClearAll={onClearAll}
			/>,
		);

		expect(screen.getAllByText('list-filter-chip').length).toBe(2);
		fireEvent.click(
			screen.getAllByRole('button', { name: /list-filter-remove/ })[0],
		);
		expect(onToggle).toHaveBeenCalledWith('status', 'active');
		fireEvent.click(screen.getByRole('button', { name: 'list-clear-all' }));
		expect(onClearAll).toHaveBeenCalledTimes(1);
	});

	test('renders nothing without an active value', () => {
		const { container } = render(
			<FilterChips
				filters={filters}
				active={{}}
				onToggle={vi.fn<(key: string, value: string) => void>()}
				onClearAll={vi.fn<() => void>()}
			/>,
		);
		expect(container.firstChild).toBeNull();
	});
});
