import { IconCalendarEvent } from '@tabler/icons-react';
/**
 * @vitest-environment jsdom
 */
import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { QueryDisplayQuery } from '~/components/query-display';

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, unknown>) => {
			if (key === 'history-events') {
				return `history-events:${String(options?.count)}`;
			}
			let text = key;
			for (const [name, value] of Object.entries(options ?? {})) {
				text = text.replaceAll(`{{${name}}}`, String(value));
			}
			return text;
		},
		i18n: { exists: () => true, language: 'fr' },
	}),
}));

import { HistoryPage } from './history-page';
import type { HistoryEvent } from './history-types';

afterEach(() => {
	cleanup();
	document.getElementById('app-shell-page-panel')?.remove();
});

const NOW = new Date();
const YESTERDAY = new Date(NOW.valueOf() - 86_400_000);

const event = (overrides: Partial<HistoryEvent>): HistoryEvent => ({
	id: 'log-1',
	at: NOW,
	actorName: 'Ada Admin',
	userId: 'user-1',
	action: 'tenant.suspended',
	ipAddress: '10.0.0.1',
	targetId: '0197b8f0-3333-7ccc-8ccc-cccccccccccc',
	...overrides,
});

import { fakeQuery } from '~/test-helpers/fake-query';

const renderPage = (
	overrides: Partial<Parameters<typeof HistoryPage>[0]> = {},
) =>
	render(
		<HistoryPage
			testId="history-test"
			title="history-title"
			events={[event({})]}
			locale="fr"
			onOpen={() => {}}
			emptyTitle="empty-title"
			emptyText="empty-text"
			query={fakeQuery()}
			{...overrides}
		/>,
	);

describe('HistoryPage', () => {
	test('renders the title row, the day heading and one line per event', () => {
		renderPage();

		expect(screen.getByText('history-title')).toBeTruthy();
		expect(screen.getByText('history-day-today')).toBeTruthy();
		expect(screen.getByText('Ada Admin')).toBeTruthy();
		expect(screen.getByText('history-action-tenant-suspended')).toBeTruthy();
		expect(screen.getByText('history-category-tenant')).toBeTruthy();
		expect(screen.getByText('history-sensitive')).toBeTruthy();
		// The prototype's activity lines carry no raw target id.
		expect(screen.queryByText(/0197b8f0/)).toBeNull();
	});

	test('groups events by local day and counts each day', () => {
		renderPage({
			events: [
				event({ id: 'a' }),
				event({ id: 'b', actorName: 'Grace' }),
				event({ id: 'c', at: YESTERDAY, actorName: 'Linus' }),
			],
		});

		expect(screen.getByText('history-day-today')).toBeTruthy();
		expect(screen.getByText('history-day-yesterday')).toBeTruthy();
		expect(screen.getAllByText('2')).toHaveLength(1);
		expect(screen.getAllByText('1')).toHaveLength(1);
	});

	test('opens the event through the row action', () => {
		const onOpen = vi.fn<(event: HistoryEvent) => void>();
		renderPage({ onOpen });

		fireEvent.click(screen.getByRole('button', { name: /Ada Admin/ }));
		expect(onOpen).toHaveBeenCalledTimes(1);
		expect(onOpen.mock.calls[0]?.[0]).toMatchObject({ id: 'log-1' });
	});

	test('shows the loading skeleton for the pending state', () => {
		renderPage({
			query: fakeQuery({ isPending: true }),
		});

		expect(screen.getByTestId('history-test-loading')).toBeTruthy();
	});

	test('shows the error surface and retries', () => {
		const onRetry = vi.fn<QueryDisplayQuery['refetch']>();
		renderPage({
			events: [],
			query: fakeQuery({ isError: true, refetch: onRetry }),
		});

		expect(screen.getByTestId('history-test-error')).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: /retry/i }));
		expect(onRetry).toHaveBeenCalledTimes(1);
	});

	test('shows the empty state without filters and the no-match state with one', () => {
		const { unmount } = renderPage({ events: [] });
		expect(screen.getByTestId('history-test-empty')).toBeTruthy();
		unmount();

		renderPage({
			events: [],
			filters: [
				{
					key: 'period',
					label: 'history-filter-period',
					icon: IconCalendarEvent,
					choices: [{ value: 'today', label: 'history-period-today' }],
				},
			],
			filtersValue: { period: ['today'] },
			onFiltersChange: () => {},
		});
		expect(screen.getByTestId('history-test-no-match')).toBeTruthy();
	});

	test('the toolbar controls share one wrapping block on a phone', () => {
		renderPage({
			filters: [
				{
					key: 'period',
					label: 'history-filter-period',
					icon: IconCalendarEvent,
					choices: [{ value: 'today', label: 'history-period-today' }],
				},
			],
			toolbarExtra: <span data-testid="extra-control" />,
			onFiltersChange: () => {},
		});

		// jsdom has no layout: this pins the wrapping classes, the width is
		// measured in a browser.
		const block = screen.getByTestId('extra-control').parentElement;
		expect(block?.className).toContain('flex-wrap');
		expect(block?.className).toContain('max-md:w-full');
		expect(block?.className).toContain('md:contents');
	});

	test('prints « — » instead of a page-local total, and the exact count when known', () => {
		const { unmount } = renderPage();
		expect(screen.getByTestId('history-test-count').textContent).toContain(
			'history-events-unknown',
		);
		unmount();

		renderPage({ totalCount: 42 });
		expect(screen.getByTestId('history-test-count').textContent).toContain(
			'history-events:42',
		);
	});

	test('renders the figures and the export action from the caller', () => {
		const onExport = vi.fn<() => void>();
		renderPage({
			cards: <div>a figure</div>,
			onExport,
			exportTestId: 'history-test-export',
		});

		expect(screen.getByText('a figure')).toBeTruthy();
		fireEvent.click(screen.getByTestId('history-test-export'));
		expect(onExport).toHaveBeenCalledTimes(1);
	});
});

// #2341: the states are rendered through `QueryDisplay` now; these snapshots
// were taken from the hand-written ladder and must stay identical. The data
// state is asserted structurally: the loaded row carries a real PersonAvatar
// whose circular radii the design-system source scanner forbids in source.
describe('HistoryPage state DOM', () => {
	test('pending', () => {
		renderPage({
			query: fakeQuery({ isPending: true }),
		});

		expect(screen.getByTestId('history-test-loading')).toMatchInlineSnapshot(`
			<div
			  aria-hidden="true"
			  class="flex flex-col gap-5"
			  data-testid="history-test-loading"
			>
			  <div
			    class="flex flex-col gap-2"
			  >
			    <div
			      aria-hidden="true"
			      class="animate-pulse bg-foreground/10 motion-reduce:animate-none rounded-large ml-1 h-4 w-24"
			    />
			    <div
			      class="overflow-clip rounded-[var(--publy-radius-control)] border bg-background"
			    >
			      <div
			        class="flex min-h-12 items-center gap-3 border-b px-3 py-2 last:border-b-0"
			      >
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none size-8 shrink-0 rounded-[10px]"
			        />
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none rounded-large h-3 w-64"
			        />
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none ml-auto h-5 w-20 rounded-[10px]"
			        />
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none rounded-large h-3 w-24"
			        />
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none rounded-large h-3 w-10"
			        />
			      </div>
			      <div
			        class="flex min-h-12 items-center gap-3 border-b px-3 py-2 last:border-b-0"
			      >
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none size-8 shrink-0 rounded-[10px]"
			        />
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none rounded-large h-3 w-64"
			        />
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none ml-auto h-5 w-20 rounded-[10px]"
			        />
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none rounded-large h-3 w-24"
			        />
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none rounded-large h-3 w-10"
			        />
			      </div>
			      <div
			        class="flex min-h-12 items-center gap-3 border-b px-3 py-2 last:border-b-0"
			      >
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none size-8 shrink-0 rounded-[10px]"
			        />
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none rounded-large h-3 w-64"
			        />
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none ml-auto h-5 w-20 rounded-[10px]"
			        />
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none rounded-large h-3 w-24"
			        />
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none rounded-large h-3 w-10"
			        />
			      </div>
			      <div
			        class="flex min-h-12 items-center gap-3 border-b px-3 py-2 last:border-b-0"
			      >
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none size-8 shrink-0 rounded-[10px]"
			        />
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none rounded-large h-3 w-64"
			        />
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none ml-auto h-5 w-20 rounded-[10px]"
			        />
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none rounded-large h-3 w-24"
			        />
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none rounded-large h-3 w-10"
			        />
			      </div>
			      <div
			        class="flex min-h-12 items-center gap-3 border-b px-3 py-2 last:border-b-0"
			      >
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none size-8 shrink-0 rounded-[10px]"
			        />
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none rounded-large h-3 w-64"
			        />
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none ml-auto h-5 w-20 rounded-[10px]"
			        />
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none rounded-large h-3 w-24"
			        />
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none rounded-large h-3 w-10"
			        />
			      </div>
			      <div
			        class="flex min-h-12 items-center gap-3 border-b px-3 py-2 last:border-b-0"
			      >
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none size-8 shrink-0 rounded-[10px]"
			        />
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none rounded-large h-3 w-64"
			        />
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none ml-auto h-5 w-20 rounded-[10px]"
			        />
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none rounded-large h-3 w-24"
			        />
			        <div
			          aria-hidden="true"
			          class="animate-pulse bg-foreground/10 motion-reduce:animate-none rounded-large h-3 w-10"
			        />
			      </div>
			    </div>
			  </div>
			</div>
		`);
	});

	test('error', () => {
		renderPage({
			events: [],
			query: fakeQuery({ isError: true }),
		});

		const alert = screen.getByTestId('history-test-error');
		expect(alert.getAttribute('role')).toBe('alert');
		expect(alert.getAttribute('aria-live')).toBe('assertive');
		expect(within(alert).getByText('query-display-error-default')).toBeTruthy();
		expect(
			within(alert).getByText('query-display-error-cause-unknown'),
		).toBeTruthy();
		expect(
			within(alert).getByRole('button', { name: 'common:retry' }),
		).toBeTruthy();
	});

	test('empty', () => {
		renderPage({ events: [] });

		const empty = screen.getByTestId('history-test-empty');
		expect(empty.getAttribute('role')).toBe('status');
		expect(within(empty).getByText('empty-title')).toBeTruthy();
		expect(within(empty).getByText('empty-text')).toBeTruthy();
	});

	test('data', () => {
		renderPage();
		const days = screen.getByTestId('history-test-days');
		const scope = within(days);

		// One day section holding one event row.
		expect(days.querySelectorAll('section')).toHaveLength(1);
		expect(scope.getByText('history-day-today')).toBeTruthy();
		expect(days.querySelectorAll('[data-history-event]')).toHaveLength(1);

		// The row mirrors the loaded composition: identity avatar, actor, action,
		// sensitive and category pills, IP and the open action.
		expect(days.querySelector('[data-slot="person-avatar"]')).toBeTruthy();
		expect(scope.getByText('AA')).toBeTruthy();
		expect(scope.getByText('Ada Admin')).toBeTruthy();
		expect(scope.getByText('history-action-tenant-suspended')).toBeTruthy();
		expect(scope.getByText('history-sensitive')).toBeTruthy();
		expect(scope.getByText('history-category-tenant')).toBeTruthy();
		expect(scope.getByText('10.0.0.1')).toBeTruthy();
		expect(days.querySelector('time')).toBeTruthy();
		expect(scope.getByRole('button', { name: /Ada Admin/ })).toBeTruthy();
	});
});
