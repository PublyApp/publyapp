/**
 * @vitest-environment jsdom
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { routeComponent } from '~/__tests__/support/render-route';
import type { ScheduledPublicationRow } from '~/lib/query/tenant-scheduled-publications';
import { ServerFailure } from '~/lib/server/server-failure';
import type { TestLabelMap } from '~/lib/testing/test-label-map';

const mocks = vi.hoisted(() => ({
	mayPublish: false,
	shouldLogout: false,
	language: 'en',
}));

vi.mock('~/lib/permissions/use-permissions', () => ({
	usePermissions: () => ({
		status: 'ready',
		can: (key: string) => mocks.mayPublish && key === 'tenant.posts.publish',
	}),
}));

vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({
		getOrCreateClient: () => ({
			posts: {
				byPostId: () => ({
					publications: {
						get: () =>
							Promise.resolve({
								data: [
									{
										publicationId: 'pub-link',
										accountDisplayHandle: '@link.example',
										status: 'scheduled',
										scheduledAtUtc: new Date('2026-08-12T09:00:00.000Z'),
										scheduledAtLocal: '2026-08-12T11:00:00+02:00',
										timeZone: 'Europe/Paris',
									},
								],
							}),
					},
				}),
				publications: {
					get: vi.fn<
						(config?: {
							queryParameters?: Record<string, unknown>;
						}) => Promise<void>
					>(),
				},
			},
		}),
	}),
	resolveApiBaseUrl: () => 'https://api.example.test',
}));

vi.mock('~/lib/query/tenants-for-picker', () => ({
	useResolvedWorkspaceTenantId: () => 'tenant-1',
}));

vi.mock('@org/shared-ts/lib/should-logout-for-failure', () => ({
	shouldLogoutForFailure: () => mocks.shouldLogout,
}));

vi.mock('@tanstack/react-router', () => ({
	useBlocker: () => ({ status: 'idle' }),
	useRouter: () => ({ invalidate: vi.fn<() => Promise<void>>() }),
	createFileRoute: () => (options: Record<string, unknown>) => ({
		...options,
		options,
	}),
	Link: ({
		children,
		to,
		params,
		...props
	}: {
		children: ReactNode;
		to: string;
		params?: Record<string, string>;
	}) => {
		let href = to;
		for (const [key, value] of Object.entries(params ?? {})) {
			href = href.replace(`$${key}`, value);
		}
		return (
			<a href={href} {...props}>
				{children}
			</a>
		);
	},
}));

// Default all-pages mock: single-page result, overridden per test.
const allPagesMock = vi.hoisted(() => ({
	rows: [] as ScheduledPublicationRow[],
	isAggregating: false,
	shouldLogout: false,
	error: null as Error | null,
	restart: vi.fn<() => void>(),
}));

vi.mock('./_use-scheduled-publication-all-pages', () => ({
	useScheduledPublicationAllPages: () => allPagesMock,
}));

const EN_LABELS: TestLabelMap = {
	calendar: 'Calendar',
	'calendar-description': 'Scheduled publications grouped by local date.',
	'calendar-empty-title': 'No publications this month',
	'calendar-empty-description': 'Scheduled publications will appear here.',
	'publish-status-scheduled': 'Scheduled',
	'publish-status-paused': 'Paused',
	'publish-status-failed': 'Failed',
	'publish-status-failed-partial': 'Failed · {{published}}/{{total}} published',
	'publication-superseded': 'Replaced',
	'publication-customized': 'Customized',
	'posts:publication-failed-cause': 'Failed: {{cause}}',
	'posts:publication-action-reconnect': 'Reconnect account',
	'posts:publication-action-edit': 'Edit post',
	'posts:publication-paused-cause': 'Paused: {{cause}}',
	'common:calendar': 'Calendar',
	'common:list-unavailable-title': 'List unavailable',
	'common:list-error-default-description': 'An error occurred.',
	'read-only': 'Read only',
};

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, string | number>) => {
			const value =
				EN_LABELS[key] ?? EN_LABELS[key.replace(/^posts:/, '')] ?? key;
			return value.replace(/\{\{(\w+)\}\}/g, (_match, name: string) =>
				String(options?.[name] ?? ''),
			);
		},
		i18n: { resolvedLanguage: mocks.language, language: mocks.language },
	}),
}));

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { Route } from './calendar';

const TenantPostsCalendarPage = routeComponent(Route);
const ORIGINAL_TIME_ZONE = process.env.TZ;

const renderPage = () => {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	const Wrapper = ({ children }: { children: ReactNode }) => (
		<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
	);

	return render(<TenantPostsCalendarPage />, { wrapper: Wrapper });
};

beforeEach(() => {
	mocks.language = 'en';
	process.env.TZ = 'Europe/Paris';
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(new Date('2026-08-01T01:00:00.000Z'));
	mocks.shouldLogout = false;
	mocks.mayPublish = false;
	allPagesMock.rows = [];
	allPagesMock.isAggregating = false;
	allPagesMock.shouldLogout = false;
	allPagesMock.error = null;
	allPagesMock.restart.mockReset();
});

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	process.env.TZ = ORIGINAL_TIME_ZONE;
	vi.clearAllMocks();
});

const CANCEL_ENTRY = /cancel.schedule/i;
const CHANGE_ENTRY = /change the date|move.schedule/i;

describe('TenantPostsCalendarPage', () => {
	test('requests and groups the viewer local month across a UTC boundary', async () => {
		allPagesMock.rows = [
			{
				id: 'pub-month-boundary',
				publicationId: 'pub-month-boundary',
				postId: 'post-1',
				postBodyPreview: 'First local day stays visible',
				accountDisplayHandle: '@paris.example',
				accountProvider: 'bluesky',
				status: 'scheduled',
				postStatus: 'scheduled',
				socialAccountId: null,
				publishedCount: 0,
				destinationCount: 1,
				superseded: false,
				customized: false,
				lastError: null,
				failureCategory: null,
				failureReason: null,
				scheduledAtUtc: new Date('2026-07-31T22:30:00.000Z'),
				scheduledAtLocal: '2026-08-01T00:30:00+02:00',
				timeZone: 'Europe/Paris',
			},
		];
		renderPage();

		expect(screen.getByRole('heading', { name: 'Calendar' })).toBeTruthy();
		expect(
			await screen.findByText('First local day stays visible'),
		).toBeTruthy();
		const day = screen.getByTestId('tenant-posts-calendar-day-2026-08-01');
		expect(day.textContent).toContain('Sat, Aug 1, 2026, 12:30 AM');
		expect(day.textContent).toContain('Europe/Paris');
		expect(
			screen.queryByTestId('tenant-posts-calendar-day-2026-07-31'),
		).toBeNull();
		expect(screen.queryByText(/coming later/i)).toBeNull();
	});

	test('renders calendar dates in the active French locale', async () => {
		mocks.language = 'fr';
		allPagesMock.rows = [
			{
				id: 'pub-french-calendar',
				publicationId: 'pub-french-calendar',
				postId: 'post-french-calendar',
				postBodyPreview: 'French calendar entry',
				accountDisplayHandle: '@paris.example',
				accountProvider: 'bluesky',
				status: 'scheduled',
				postStatus: 'scheduled',
				socialAccountId: null,
				publishedCount: 0,
				destinationCount: 1,
				superseded: false,
				customized: false,
				lastError: null,
				failureCategory: null,
				failureReason: null,
				scheduledAtUtc: new Date('2026-07-31T22:30:00.000Z'),
				scheduledAtLocal: '2026-08-01T00:30:00+02:00',
				timeZone: 'Europe/Paris',
			},
		];
		renderPage();

		const day = await screen.findByTestId(
			'tenant-posts-calendar-day-2026-08-01',
		);
		expect(day.textContent).toContain('sam. 1 août 2026');
		expect(day.textContent).toContain('sam. 1 août 2026, 0:30');
	});

	test('uses the standard empty state for a month without rows', async () => {
		allPagesMock.rows = [];
		renderPage();

		expect(
			await screen.findByTestId('tenant-posts-calendar-empty'),
		).toBeTruthy();
		expect(screen.getByText('No publications this month')).toBeTruthy();
	});

	test('aggregates rows from multiple cursor pages into one combined view', async () => {
		allPagesMock.rows = [
			{
				id: 'pub-page-1',
				publicationId: 'pub-page-1',
				postId: 'post-1',
				postBodyPreview: 'First calendar page',
				accountDisplayHandle: null,
				accountProvider: 'bluesky',
				status: 'scheduled',
				postStatus: 'scheduled',
				socialAccountId: null,
				publishedCount: 0,
				destinationCount: 1,
				superseded: false,
				customized: false,
				lastError: null,
				failureCategory: null,
				failureReason: null,
				scheduledAtUtc: new Date('2026-08-10T10:00:00.000Z'),
				scheduledAtLocal: '2026-08-10T12:00:00+02:00',
				timeZone: 'Europe/Paris',
			},
			{
				id: 'pub-page-2',
				publicationId: 'pub-page-2',
				postId: 'post-2',
				postBodyPreview: 'Second calendar page',
				accountDisplayHandle: null,
				accountProvider: 'bluesky',
				status: 'paused',
				postStatus: 'scheduled',
				socialAccountId: null,
				publishedCount: 0,
				destinationCount: 1,
				superseded: false,
				customized: false,
				lastError: null,
				failureCategory: null,
				failureReason: null,
				scheduledAtUtc: new Date('2026-08-20T10:00:00.000Z'),
				scheduledAtLocal: '2026-08-20T12:00:00+02:00',
				timeZone: 'Europe/Paris',
			},
		];
		renderPage();

		expect(await screen.findByText('First calendar page')).toBeTruthy();
		expect(screen.getByText('Second calendar page')).toBeTruthy();

		const day1 = screen.getByTestId('tenant-posts-calendar-day-2026-08-10');
		expect(day1.textContent).toContain('First calendar page');
		const day2 = screen.getByTestId('tenant-posts-calendar-day-2026-08-20');
		expect(day2.textContent).toContain('Second calendar page');
	});

	test('agenda rows link to the post edit page so the operator can resolve them', async () => {
		allPagesMock.rows = [
			{
				id: 'pub-link',
				publicationId: 'pub-link',
				postId: 'post-link',
				postBodyPreview: 'Linked calendar entry',
				accountDisplayHandle: '@link.example',
				accountProvider: 'bluesky',
				status: 'paused',
				postStatus: 'scheduled',
				socialAccountId: null,
				publishedCount: 0,
				destinationCount: 1,
				superseded: false,
				customized: false,
				lastError: null,
				failureCategory: null,
				failureReason: null,
				scheduledAtUtc: new Date('2026-08-12T09:00:00.000Z'),
				scheduledAtLocal: '2026-08-12T11:00:00+02:00',
				timeZone: 'Europe/Paris',
			},
		];
		renderPage();

		const day = await screen.findByTestId(
			'tenant-posts-calendar-day-2026-08-12',
		);
		const link = day.querySelector('a');
		expect(link).not.toBeNull();
		expect(link?.getAttribute('href')).toBe('/tenant/posts/post-link/edit');
		expect(link?.textContent).toContain('Linked calendar entry');
	});

	describe('cancelling a schedule', () => {
		beforeEach(() => {
			allPagesMock.rows = [
				{
					id: 'pub-link',
					publicationId: 'pub-link',
					postId: 'post-link',
					postBodyPreview: 'Linked calendar entry',
					accountDisplayHandle: '@link.example',
					accountProvider: 'bluesky',
					status: 'scheduled',
					postStatus: 'scheduled',
					socialAccountId: null,
					publishedCount: 0,
					destinationCount: 1,
					superseded: false,
					customized: false,
					lastError: null,
					failureCategory: null,
					failureReason: null,
					scheduledAtUtc: new Date('2026-08-12T09:00:00.000Z'),
					scheduledAtLocal: '2026-08-12T11:00:00+02:00',
					timeZone: 'Europe/Paris',
				},
			];
		});

		test('an agenda row has no menu for a viewer who may not publish', async () => {
			renderPage();
			await screen.findByTestId('tenant-posts-calendar-day-2026-08-12');

			expect(
				screen.queryByTestId('tenant-schedule-actions-pub-link'),
			).toBeNull();
		});

		test('an agenda row changes the date of the whole post from its menu', async () => {
			mocks.mayPublish = true;
			renderPage();
			fireEvent.click(
				await screen.findByTestId('tenant-schedule-actions-pub-link'),
			);
			fireEvent.click(
				await screen.findByRole('menuitem', { name: CHANGE_ENTRY }),
			);

			expect(
				await screen.findByTestId('tenant-move-schedule-drawer'),
			).toBeTruthy();
		});

		test('an agenda row cancels the whole post from its menu', async () => {
			mocks.mayPublish = true;
			renderPage();
			fireEvent.click(
				await screen.findByTestId('tenant-schedule-actions-pub-link'),
			);
			fireEvent.click(
				await screen.findByRole('menuitem', { name: CANCEL_ENTRY }),
			);

			expect(
				(await screen.findByTestId('tenant-cancel-schedule-accounts'))
					.textContent,
			).toContain('@link.example');
		});
	});

	test('agenda row renders the transparent pause cause with a reconnect next action', async () => {
		allPagesMock.rows = [
			{
				id: 'pub-paused-cause',
				publicationId: 'pub-paused-cause',
				postId: 'post-paused-cause',
				postBodyPreview: 'Paused with a stored cause',
				accountDisplayHandle: '@paused.example',
				accountProvider: 'bluesky',
				status: 'paused',
				postStatus: 'scheduled',
				socialAccountId: null,
				publishedCount: 0,
				destinationCount: 1,
				superseded: false,
				customized: false,
				lastError: 'account disconnected',
				failureCategory: null,
				failureReason: null,
				scheduledAtUtc: new Date('2026-08-12T09:00:00.000Z'),
				scheduledAtLocal: '2026-08-12T11:00:00+02:00',
				timeZone: 'Europe/Paris',
			},
		];
		renderPage();

		await screen.findByText('Paused with a stored cause');
		const cause = screen.getByTestId('tenant-posts-publication-cause');
		expect(cause.textContent).toContain('Paused: account disconnected');
		const recoveryLink = screen.getByRole('link', {
			name: 'Reconnect account',
		});
		expect(recoveryLink.getAttribute('href')).toBe(
			'/tenant/settings/integrations',
		);
	});

	test('groups by scheduledAtUtc in the viewer zone, not the publication zone', async () => {
		// A publication at 2026-07-31T22:30 UTC is in the Europe/Paris viewer
		// zone on 2026-08-01, but its publication zone (e.g. America/New_York)
		// would show 2026-07-31. The viewer-zone proof requires that the
		// grouping date is derived from scheduledAtUtc via the viewer's local
		// calendar, not from scheduledAtLocal's date component.
		allPagesMock.rows = [
			{
				id: 'pub-zone-proof',
				publicationId: 'pub-zone-proof',
				postId: 'post-zone',
				postBodyPreview: 'Zone divergence proof',
				accountDisplayHandle: '@zone.example',
				accountProvider: 'bluesky',
				status: 'scheduled',
				postStatus: 'scheduled',
				socialAccountId: null,
				publishedCount: 0,
				destinationCount: 1,
				superseded: false,
				customized: false,
				lastError: null,
				failureCategory: null,
				failureReason: null,
				scheduledAtUtc: new Date('2026-07-31T22:30:00.000Z'),
				scheduledAtLocal: '2026-07-31T18:30:00-04:00',
				timeZone: 'America/New_York',
			},
		];
		renderPage();

		expect(await screen.findByText('Zone divergence proof')).toBeTruthy();
		// Viewer zone (Europe/Paris) sees 2026-08-01, NOT 2026-07-31.
		expect(
			screen.getByTestId('tenant-posts-calendar-day-2026-08-01'),
		).toBeTruthy();
		expect(
			screen.queryByTestId('tenant-posts-calendar-day-2026-07-31'),
		).toBeNull();
	});

	test('per-destination rows: mixed status, replaced row and customized badge', async () => {
		const base = {
			postId: 'post-multi',
			postBodyPreview: 'One idea, three networks',
			socialAccountId: null,
			scheduledAtUtc: new Date('2026-08-10T10:00:00.000Z'),
			scheduledAtLocal: '2026-08-10T12:00:00+02:00',
			timeZone: 'Europe/Paris',
		};
		allPagesMock.rows = [
			{
				...base,
				id: 'pub-failed',
				publicationId: 'pub-failed',
				accountDisplayHandle: '@failed.example',
				accountProvider: 'bluesky',
				status: 'failed',
				postStatus: 'failed',
				publishedCount: 1,
				destinationCount: 2,
				superseded: false,
				customized: true,
				lastError: 'provider refused',
				failureCategory: null,
				failureReason: null,
			},
			{
				...base,
				id: 'pub-old',
				publicationId: 'pub-old',
				accountDisplayHandle: '@old.example',
				accountProvider: 'bluesky',
				status: 'failed',
				postStatus: 'failed',
				publishedCount: 1,
				destinationCount: 2,
				superseded: true,
				customized: false,
				lastError: 'an old failure',
				failureCategory: null,
				failureReason: null,
			},
		];
		renderPage();

		await screen.findAllByText('One idea, three networks');
		const [live] = screen.getAllByTestId('tenant-posts-status-pill');
		expect(live?.textContent).toBe('Failed · 1/2 published');
		expect(
			screen.getByTestId('tenant-posts-customized-badge').textContent,
		).toBe('Customized');
		// The replaced row: muted, labelled, and its stale failure is not shown.
		expect(
			screen.getByTestId('tenant-posts-superseded-label').textContent,
		).toBe('Replaced');
		expect(
			screen.getAllByTestId('tenant-posts-publication-cause'),
		).toHaveLength(1);
		expect(screen.queryByText('Failed: an old failure')).toBeNull();
		expect(document.querySelectorAll('[data-superseded="true"]').length).toBe(
			1,
		);
	});

	test('logs out only when the centralized failure classifier selects the error', async () => {
		allPagesMock.shouldLogout = true;
		renderPage();

		await waitFor(() => {
			expect(screen.getByTestId('logout-redirect')).toBeTruthy();
		});
	});

	test('restarts the complete cursor walk from the error view', async () => {
		allPagesMock.error = new Error('request failed');
		renderPage();

		fireEvent.click(
			await screen.findByRole('button', { name: 'common:retry' }),
		);

		expect(allPagesMock.restart).toHaveBeenCalledOnce();
	});

	// Owner decision 04/11: no technical detail in the UI (status, problem
	// title/detail); the raw cause goes to the log only.
	test('shows the shared server error, never the raw technical cause', async () => {
		allPagesMock.error = new ServerFailure({
			responseStatusCode: 500,
			status: 500,
			title: 'Internal Server Error',
			detail: 'Calendar data could not be loaded from the publishing service.',
			translationKey: 'calendar-load-failed',
		});
		renderPage();

		expect(await screen.findByRole('alert')).toBeTruthy();
		expect(screen.queryByText(/Calendar data could not be loaded/)).toBeNull();
		expect(screen.queryByText(/Internal Server Error|HTTP 500/)).toBeNull();
	});
});
