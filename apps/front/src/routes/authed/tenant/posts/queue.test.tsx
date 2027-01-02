/**
 * @vitest-environment jsdom
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { routeComponent } from '~/__tests__/support/render-route';
import type { TestLabelMap } from '~/lib/testing/test-label-map';
import { stubWindowWidth } from '~/test-helpers/stub-window-width';

const mocks = vi.hoisted(() => ({
	get: vi.fn<
		(options?: {
			queryParameters?: { from?: string; to?: string };
		}) => Promise<{
			data: Record<string, unknown>[];
			nextCursor: string | null;
		}>
	>(),
	postPublications: vi.fn<() => Promise<{ data: Record<string, unknown>[] }>>(),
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
				publications: { get: mocks.get },
				byPostId: () => ({ publications: { get: mocks.postPublications } }),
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

const EN_LABELS: TestLabelMap = {
	queue: 'Queue',
	'queue-description': 'Upcoming publications across your connected accounts.',
	'queue-empty-title': 'No queued publications',
	'queue-empty-description': 'Scheduled publications will appear here.',
	'queue-post-label': 'Post',
	'queue-account-label': 'Account',
	'queue-status-label': 'Status',
	'queue-scheduled-label': 'Scheduled for',
	'publish-status-scheduled': 'Scheduled',
	'publish-status-in-progress': 'In progress…',
	'publish-status-paused': 'Paused',
	'publish-status-failed': 'Failed',
	'publish-status-published': 'Published',
	'publish-status-failed-partial': 'Failed · {{published}}/{{total}} published',
	'publication-superseded': 'Replaced',
	'publication-customized': 'Customized',
	'posts:publication-open-post': 'Open post',
	'posts:publication-category-message-reconnect': 'Account needs reconnecting.',
	'posts:publication-category-message-unknown': 'Outcome unclassified.',
	'posts:publication-reason-post-deleted': 'The post was deleted.',
	'posts:publication-reason-content-refused':
		'The network refused the content.',
	'posts:publication-reason-media-missing-in-segment':
		'Image {{image}} of segment {{segment}} is no longer available.',
	'posts:publication-progress':
		'Published {{published}} of {{total}} segments; segment {{segment}} failed.',
	'posts:publication-with-progress': '{{progress}} {{message}}',
	'posts:publication-reason-with-cause': '{{message}} ({{cause}})',
	'posts:publication-failed-cause': 'Failed: {{cause}}',
	'posts:publication-action-reconnect': 'Reconnect account',
	'posts:publication-action-edit': 'Edit post',
	'posts:publication-paused-cause': 'Paused: {{cause}}',
	'common:queue': 'Queue',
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
import { Route } from './queue';

const TenantPostsQueuePage = routeComponent(Route);

const renderPage = () => {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	const Wrapper = ({ children }: { children: ReactNode }) => (
		<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
	);

	return render(<TenantPostsQueuePage />, { wrapper: Wrapper });
};

beforeEach(() => {
	mocks.language = 'en';
	mocks.get.mockResolvedValue({
		data: [
			{
				publicationId: 'pub-1',
				postId: 'post-1',
				postBodyPreview: 'A real scheduled post',
				accountDisplayHandle: '@publy.example',
				status: 'scheduled',
				postStatus: 'scheduled',
				scheduledAtUtc: new Date('2026-08-31T18:30:00.000Z'),
				scheduledAtLocal: '2026-08-31T20:30:00+02:00',
				timeZone: 'Europe/Paris',
			},
			{
				publicationId: 'pub-2',
				postId: 'post-2',
				postBodyPreview: 'Paused after account disconnect',
				accountDisplayHandle: '@paused.example',
				status: 'paused',
				postStatus: 'scheduled',
				lastError: 'account disconnected',
				scheduledAtUtc: new Date('2026-09-01T18:30:00.000Z'),
				scheduledAtLocal: '2026-09-01T20:30:00+02:00',
				timeZone: 'Europe/Paris',
			},
		],
		nextCursor: null,
	});
	mocks.shouldLogout = false;
	mocks.mayPublish = false;
});

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.clearAllMocks();
});

const CANCEL_ENTRY = /cancel.schedule/i;
const CHANGE_ENTRY = /change the date|move.schedule/i;

describe('TenantPostsQueuePage', () => {
	test('renders real queue rows in backend order with status and supplied schedule', async () => {
		renderPage();

		expect(screen.getByRole('heading', { name: 'Queue' })).toBeTruthy();
		expect(await screen.findByText('A real scheduled post')).toBeTruthy();
		expect(screen.getByText('Paused after account disconnect')).toBeTruthy();
		expect(
			screen
				.getAllByRole('row')[1]
				?.textContent?.indexOf('A real scheduled post'),
		).toBeGreaterThan(-1);
		expect(screen.getByText('Scheduled')).toBeTruthy();
		expect(screen.getByText('Paused')).toBeTruthy();
		expect(screen.getByText('Paused: account disconnected')).toBeTruthy();
		expect(
			screen
				.getByRole('link', {
					name: 'Reconnect account',
				})
				.getAttribute('href'),
		).toBe('/tenant/settings/integrations');
		expect(screen.getByText('Mon, Aug 31, 2026, 8:30 PM')).toBeTruthy();
		expect(screen.getAllByText('Europe/Paris').length).toBeGreaterThan(0);
		expect(screen.queryByText(/coming later/i)).toBeNull();
	});

	test('renders queued publication times in the active French locale', async () => {
		mocks.language = 'fr';
		renderPage();

		expect(await screen.findByText('A real scheduled post')).toBeTruthy();
		expect(screen.getByText('lun. 31 août 2026, 20:30')).toBeTruthy();
	});

	test('the page grows with its rows: no fixed height in the chain', async () => {
		renderPage();
		await screen.findByText('A real scheduled post');

		const pageRoot = screen.getByTestId('tenant-posts-queue-page');
		expect(pageRoot.className).toContain('min-h-full');
		expect(pageRoot.className).not.toMatch(/(^| )(h-full|min-h-0)( |$)/);

		const tableShell = screen.getByTestId('tenant-posts-queue-table');
		expect(pageRoot.contains(tableShell)).toBe(true);
	});

	test('uses the standard empty table state instead of the placeholder', async () => {
		mocks.get.mockResolvedValue({ data: [], nextCursor: null });
		renderPage();

		expect(
			await screen.findByTestId('tenant-posts-queue-table-empty'),
		).toBeTruthy();
		expect(screen.getByText('No queued publications')).toBeTruthy();
	});

	test('logs out only when the centralized failure classifier selects the error', async () => {
		mocks.get.mockRejectedValue(new Error('invalid session'));
		mocks.shouldLogout = true;
		renderPage();

		await waitFor(() => {
			expect(screen.getByTestId('logout-redirect')).toBeTruthy();
		});
	});

	test('polls while a publication is in progress', async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		mocks.get.mockResolvedValue({
			data: [
				{
					publicationId: 'pub-progress',
					postId: 'post-progress',
					postBodyPreview: 'Publishing now',
					accountDisplayHandle: '@publy.example',
					status: 'in_progress',
					postStatus: 'scheduled',
					scheduledAtUtc: new Date('2026-08-31T18:30:00.000Z'),
					scheduledAtLocal: '2026-08-31T20:30:00+02:00',
					timeZone: 'Europe/Paris',
				},
			],
			nextCursor: null,
		});
		renderPage();
		await screen.findByText('Publishing now');
		const initialCalls = mocks.get.mock.calls.length;

		await act(() => vi.advanceTimersByTime(5_000));

		await waitFor(() => {
			expect(mocks.get.mock.calls.length).toBeGreaterThan(initialCalls);
		});
	});

	test('does not poll while every publication is stable', async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		mocks.get.mockResolvedValue({
			data: [
				{
					publicationId: 'pub-paused',
					postId: 'post-paused',
					postBodyPreview: 'Paused after account disconnect',
					accountDisplayHandle: '@paused.example',
					status: 'paused',
					postStatus: 'scheduled',
					lastError: 'account disconnected',
					scheduledAtUtc: new Date('2026-09-01T18:30:00.000Z'),
					scheduledAtLocal: '2026-09-01T20:30:00+02:00',
					timeZone: 'Europe/Paris',
				},
			],
			nextCursor: null,
		});
		renderPage();
		await screen.findByText('Paused after account disconnect');
		const initialCalls = mocks.get.mock.calls.length;

		await act(() => vi.advanceTimersByTime(6_000));

		expect(mocks.get).toHaveBeenCalledTimes(initialCalls);
	});

	test('walks through scheduled -> in_progress -> published and stops polling afterwards', async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		vi.setSystemTime(new Date('2026-08-31T18:30:00.000Z'));
		mocks.get
			.mockResolvedValueOnce({
				data: [
					{
						publicationId: 'pub-walk',
						postId: 'post-walk',
						postBodyPreview: 'Walk me through',
						accountDisplayHandle: '@publy.example',
						status: 'scheduled',
						postStatus: 'scheduled',
						scheduledAtUtc: new Date('2026-08-31T18:30:00.000Z'),
						scheduledAtLocal: '2026-08-31T20:30:00+02:00',
						timeZone: 'Europe/Paris',
					},
				],
				nextCursor: null,
			})
			.mockResolvedValueOnce({
				data: [
					{
						publicationId: 'pub-walk',
						postId: 'post-walk',
						postBodyPreview: 'Walk me through',
						accountDisplayHandle: '@publy.example',
						status: 'in_progress',
						postStatus: 'scheduled',
						scheduledAtUtc: new Date('2026-08-31T18:30:00.000Z'),
						scheduledAtLocal: '2026-08-31T20:30:00+02:00',
						timeZone: 'Europe/Paris',
					},
				],
				nextCursor: null,
			})
			.mockResolvedValueOnce({
				data: [
					{
						publicationId: 'pub-walk',
						postId: 'post-walk',
						postBodyPreview: 'Walk me through',
						accountDisplayHandle: '@publy.example',
						status: 'published',
						postStatus: 'published',
						scheduledAtUtc: new Date('2026-08-31T18:30:00.000Z'),
						scheduledAtLocal: '2026-08-31T20:30:00+02:00',
						timeZone: 'Europe/Paris',
					},
				],
				nextCursor: null,
			})
			.mockResolvedValue({
				data: [],
				nextCursor: null,
			});
		renderPage();
		await screen.findByText('Walk me through');
		const initialCalls = mocks.get.mock.calls.length;
		expect(initialCalls).toBe(1);

		await act(async () => {
			await vi.advanceTimersByTimeAsync(5_000);
		});
		await act(async () => {
			await vi.advanceTimersByTimeAsync(5_000);
		});
		await act(async () => {
			await vi.advanceTimersByTimeAsync(5_000);
		});

		await waitFor(() => {
			expect(mocks.get.mock.calls.length).toBe(3);
		});

		const callsAfterStop = mocks.get.mock.calls.length;
		await act(async () => {
			await vi.advanceTimersByTimeAsync(10_000);
		});
		expect(mocks.get.mock.calls.length).toBe(callsAfterStop);
	});

	test('waits until the next scheduled instant before refetching', async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		vi.setSystemTime(new Date('2026-08-31T18:00:00.000Z'));
		mocks.get.mockResolvedValueOnce({
			data: [
				{
					publicationId: 'pub-future',
					postId: 'post-future',
					postBodyPreview: 'Future scheduled',
					accountDisplayHandle: '@publy.example',
					status: 'scheduled',
					postStatus: 'scheduled',
					scheduledAtUtc: new Date('2026-08-31T18:00:12.000Z'),
					scheduledAtLocal: '2026-08-31T20:00:12+02:00',
					timeZone: 'Europe/Paris',
				},
			],
			nextCursor: null,
		});
		mocks.get.mockResolvedValue({
			data: [],
			nextCursor: null,
		});
		renderPage();
		await screen.findByText('Future scheduled');
		const initialCalls = mocks.get.mock.calls.length;
		expect(initialCalls).toBe(1);

		await act(async () => {
			await vi.advanceTimersByTimeAsync(6_000);
		});
		expect(mocks.get.mock.calls.length).toBe(initialCalls);

		await act(async () => {
			await vi.advanceTimersByTimeAsync(6_000);
		});
		expect(mocks.get.mock.calls.length).toBeGreaterThan(initialCalls);
	});

	test("links a queue row's post to its edit page so the operator can open it", async () => {
		renderPage();
		await screen.findByText('A real scheduled post');

		const link = screen.getByRole('link', { name: 'A real scheduled post' });
		expect(link.getAttribute('href')).toBe('/tenant/posts/post-1/edit');
		// The link carries the shared "Open post" affordance label.
		expect(link.getAttribute('title')).toBe('Open post');
	});

	test('a failed or paused row without a cause shows its category message, a new category the generic one', async () => {
		const base = {
			postStatus: 'scheduled',
			accountDisplayHandle: '@paused.example',
			lastError: null,
			scheduledAtUtc: new Date('2026-09-01T18:30:00.000Z'),
			scheduledAtLocal: '2026-09-01T20:30:00+02:00',
			timeZone: 'Europe/Paris',
		};
		mocks.get.mockResolvedValue({
			data: [
				{
					...base,
					publicationId: 'pub-a',
					postId: 'post-a',
					postBodyPreview: 'Paused without a cause',
					status: 'paused',
					failureCategory: 'reconnect',
				},
				{
					...base,
					publicationId: 'pub-b',
					postId: 'post-b',
					postBodyPreview: 'Failed with a new category',
					status: 'failed',
					failureCategory: 'brand_new',
				},
			],
			nextCursor: null,
		});
		renderPage();
		await screen.findByText('Paused without a cause');

		expect(
			screen
				.getAllByTestId('tenant-posts-publication-cause')
				.map((node) => node.textContent),
		).toEqual([
			expect.stringContaining('Paused: Account needs reconnecting.'),
			'Failed: Outcome unclassified.',
		]);
	});

	test('a reason code shows its translated sentence in the queue', async () => {
		mocks.get.mockResolvedValue({
			data: [
				{
					publicationId: 'pub-r',
					postId: 'post-r',
					postBodyPreview: 'Failed with a reason',
					accountDisplayHandle: '@x.example',
					status: 'failed',
					postStatus: 'scheduled',
					lastError: null,
					failureCategory: 'fix_content',
					failureReason: 'post_deleted',
					scheduledAtUtc: new Date('2026-09-01T18:30:00.000Z'),
					scheduledAtLocal: '2026-09-01T20:30:00+02:00',
					timeZone: 'Europe/Paris',
				},
			],
			nextCursor: null,
		});
		renderPage();
		await screen.findByText('Failed with a reason');

		expect(
			screen.getByTestId('tenant-posts-publication-cause').textContent,
		).toBe('Failed: The post was deleted.');
	});

	test('a thread failure says how far it got, from numbers and not from a sentence', async () => {
		mocks.get.mockResolvedValue({
			data: [
				{
					publicationId: 'pub-t',
					postId: 'post-t',
					postBodyPreview: 'Thread that stopped',
					accountDisplayHandle: '@x.example',
					status: 'failed',
					postStatus: 'scheduled',
					lastError: '400 bad record',
					failureCategory: 'fix_content',
					failureReason: 'content_refused',
					failureSegment: 3,
					failureSegmentTotal: 5,
					scheduledAtUtc: new Date('2026-09-01T18:30:00.000Z'),
					scheduledAtLocal: '2026-09-01T20:30:00+02:00',
					timeZone: 'Europe/Paris',
				},
			],
			nextCursor: null,
		});
		renderPage();
		await screen.findByText('Thread that stopped');

		expect(
			screen.getByTestId('tenant-posts-publication-cause').textContent,
		).toBe(
			'Failed: Published 2 of 5 segments; segment 3 failed. The network refused the content. (400 bad record)',
		);
	});

	test('a missing image names its segment and image number', async () => {
		mocks.get.mockResolvedValue({
			data: [
				{
					publicationId: 'pub-m',
					postId: 'post-m',
					postBodyPreview: 'Image went missing',
					accountDisplayHandle: '@x.example',
					status: 'failed',
					postStatus: 'scheduled',
					lastError: null,
					failureCategory: 'fix_content',
					failureReason: 'media_missing',
					failureSegment: 2,
					failureSegmentTotal: 3,
					failureImage: 1,
					scheduledAtUtc: new Date('2026-09-01T18:30:00.000Z'),
					scheduledAtLocal: '2026-09-01T20:30:00+02:00',
					timeZone: 'Europe/Paris',
				},
			],
			nextCursor: null,
		});
		renderPage();
		await screen.findByText('Image went missing');

		expect(
			screen.getByTestId('tenant-posts-publication-cause').textContent,
		).toBe('Failed: Image 1 of segment 2 is no longer available.');
	});

	test('shows the transparent pause cause with a reconnect next action under the status', async () => {
		mocks.get.mockResolvedValue({
			data: [
				{
					publicationId: 'pub-paused-cause',
					postId: 'post-paused-cause',
					postBodyPreview: 'Paused row with a stored cause',
					accountDisplayHandle: '@paused.example',
					status: 'paused',
					postStatus: 'scheduled',
					lastError: 'token expired',
					scheduledAtUtc: new Date('2026-09-01T18:30:00.000Z'),
					scheduledAtLocal: '2026-09-01T20:30:00+02:00',
					timeZone: 'Europe/Paris',
				},
			],
			nextCursor: null,
		});
		renderPage();
		await screen.findByText('Paused row with a stored cause');

		const cause = screen.getByTestId('tenant-posts-publication-cause');
		expect(cause.textContent).toContain('Paused: token expired');
		const recoveryLink = screen.getByRole('link', {
			name: 'Reconnect account',
		});
		expect(recoveryLink.getAttribute('href')).toBe(
			'/tenant/settings/integrations',
		);
	});

	test('a paused row whose content was refused asks to edit the post, never to reconnect', async () => {
		mocks.get.mockResolvedValue({
			data: [
				{
					publicationId: 'pub-refused',
					postId: 'post-refused',
					postBodyPreview: 'Paused row with refused content',
					accountDisplayHandle: '@paused.example',
					status: 'paused',
					postStatus: 'scheduled',
					failureCategory: 'fix_content',
					failureReason: 'content_refused',
					lastError: 'Text too long',
					scheduledAtUtc: new Date('2026-09-01T18:30:00.000Z'),
					scheduledAtLocal: '2026-09-01T20:30:00+02:00',
					timeZone: 'Europe/Paris',
				},
			],
			nextCursor: null,
		});
		renderPage();
		await screen.findByText('Paused row with refused content');

		expect(
			screen.getByRole('link', { name: 'Edit post' }).getAttribute('href'),
		).toBe('/tenant/posts/post-refused/edit');
		expect(
			screen.queryByRole('link', { name: 'Reconnect account' }),
		).toBeNull();
	});

	test('sends a from query parameter 24 hours in the past so a row due seconds before page open is visible', async () => {
		// The queue page opens, an operator navigates to /tenant/posts/queue,
		// the page fetches with `from = now - 24h`. The API filter
		// `ScheduledAtUtc >= FromUtc` would otherwise exclude any row due
		// seconds before the page opens — leaving the page empty even though
		// the worker has not yet picked the row up. The page therefore uses a
		// 24-hour past grace on the queue window, kept narrow enough that
		// ancient scheduled rows cannot bleed in. The grace is verified here
		// by inspecting the query parameters the page sends to the API client.
		vi.useFakeTimers({ shouldAdvanceTime: true });
		vi.setSystemTime(new Date('2026-08-31T18:30:00.000Z'));
		mocks.get.mockResolvedValue({
			data: [],
			nextCursor: null,
		});
		renderPage();
		await screen.findByTestId('tenant-posts-queue-page');

		expect(mocks.get).toHaveBeenCalledTimes(1);
		const args = mocks.get.mock.calls[0]?.[0] as {
			queryParameters?: { from?: string; to?: string };
		};
		const fromIso = args?.queryParameters?.from;
		const toIso = args?.queryParameters?.to;
		expect(fromIso).toBeDefined();
		expect(toIso).toBeDefined();
		const fromMs = new Date(fromIso!).valueOf();
		const toMs = new Date(toIso!).valueOf();
		const nowMs = new Date('2026-08-31T18:30:00.000Z').valueOf();
		// 24h past grace (bounded) + 31d future horizon, exactly the 32d
		// API maximum window — anything wider than that 422s.
		expect(nowMs - fromMs).toBe(24 * 60 * 60 * 1000);
		expect(toMs - fromMs).toBe(32 * 24 * 60 * 60 * 1000);
	});

	test('shows a failed destination of a partly published post as "Failed · 1/2 published"', async () => {
		mocks.get.mockResolvedValue({
			data: [
				{
					publicationId: 'pub-failed',
					postId: 'post-mixed',
					postBodyPreview: 'Went out on one network only',
					accountDisplayHandle: '@failed.example',
					status: 'failed',
					postStatus: 'failed',
					publishedCount: 1,
					destinationCount: 2,
					superseded: false,
					customized: false,
					lastError: 'provider refused',
					scheduledAtUtc: new Date('2026-08-31T18:30:00.000Z'),
					scheduledAtLocal: '2026-08-31T20:30:00+02:00',
					timeZone: 'Europe/Paris',
				},
				{
					publicationId: 'pub-sibling',
					postId: 'post-mixed',
					postBodyPreview: 'Went out on one network only',
					accountDisplayHandle: '@sibling.example',
					status: 'scheduled',
					postStatus: 'failed',
					publishedCount: 1,
					destinationCount: 2,
					superseded: false,
					customized: false,
					scheduledAtUtc: new Date('2026-09-01T18:30:00.000Z'),
					scheduledAtLocal: '2026-09-01T20:30:00+02:00',
					timeZone: 'Europe/Paris',
				},
			],
			nextCursor: null,
		});
		renderPage();

		const pills = await screen.findAllByTestId('tenant-posts-status-pill');
		// The failed destination reads as ONE combined status, not "Failed" twice.
		expect(pills[0]?.textContent).toBe('Failed · 1/2 published');
		// A destination that is not itself failed keeps its own pill and gets the
		// post-level detail beneath it.
		expect(pills[1]?.textContent).toBe('Scheduled');
		expect(screen.getByTestId('tenant-posts-mixed-status').textContent).toBe(
			'Failed · 1/2 published',
		);
	});

	test('a failed post with nothing published, or fully published, shows no counts', async () => {
		mocks.get.mockResolvedValue({
			data: [
				{
					publicationId: 'pub-none',
					postId: 'post-none',
					postBodyPreview: 'Nothing went out',
					accountDisplayHandle: '@none.example',
					status: 'failed',
					postStatus: 'failed',
					publishedCount: 0,
					destinationCount: 2,
					superseded: false,
					customized: false,
					scheduledAtUtc: new Date('2026-08-31T18:30:00.000Z'),
					scheduledAtLocal: '2026-08-31T20:30:00+02:00',
					timeZone: 'Europe/Paris',
				},
			],
			nextCursor: null,
		});
		renderPage();

		const [pill] = await screen.findAllByTestId('tenant-posts-status-pill');
		expect(pill?.textContent).toBe('Failed');
		expect(screen.queryByTestId('tenant-posts-mixed-status')).toBeNull();
	});

	test('a superseded row is muted, labelled Replaced, and its old failure is not shown', async () => {
		mocks.get.mockResolvedValue({
			data: [
				{
					publicationId: 'pub-old',
					postId: 'post-reissued',
					postBodyPreview: 'Re-issued post',
					accountDisplayHandle: '@reissued.example',
					status: 'failed',
					postStatus: 'scheduled',
					publishedCount: 0,
					destinationCount: 1,
					superseded: true,
					customized: false,
					lastError: 'provider unreachable',
					scheduledAtUtc: new Date('2026-08-31T18:30:00.000Z'),
					scheduledAtLocal: '2026-08-31T20:30:00+02:00',
					timeZone: 'Europe/Paris',
				},
			],
			nextCursor: null,
		});
		renderPage();

		const label = await screen.findByTestId('tenant-posts-superseded-label');
		expect(label.textContent).toBe('Replaced');
		expect(screen.queryByTestId('tenant-posts-status-pill')).toBeNull();
		expect(screen.queryByTestId('tenant-posts-publication-cause')).toBeNull();
		expect(
			document.querySelectorAll('[data-superseded="true"]').length,
		).toBeGreaterThan(0);
	});

	test('a replaced row that did publish keeps its own status instead of reading Replaced', async () => {
		mocks.get.mockResolvedValue({
			data: [
				{
					publicationId: 'pub-old-published',
					postId: 'post-reissued',
					postBodyPreview: 'Published then re-issued',
					accountDisplayHandle: '@reissued.example',
					status: 'published',
					postStatus: 'scheduled',
					publishedCount: 1,
					destinationCount: 1,
					superseded: true,
					customized: false,
					scheduledAtUtc: new Date('2026-08-31T18:30:00.000Z'),
					scheduledAtLocal: '2026-08-31T20:30:00+02:00',
					timeZone: 'Europe/Paris',
				},
			],
			nextCursor: null,
		});
		renderPage();

		const [pill] = await screen.findAllByTestId('tenant-posts-status-pill');
		expect(pill?.textContent).toBe('Published');
		expect(screen.queryByTestId('tenant-posts-superseded-label')).toBeNull();
	});

	test('a customized destination row carries the Customized badge', async () => {
		mocks.get.mockResolvedValue({
			data: [
				{
					publicationId: 'pub-custom',
					postId: 'post-custom',
					postBodyPreview: 'Tailored post',
					accountDisplayHandle: '@tailored.example',
					status: 'scheduled',
					postStatus: 'scheduled',
					publishedCount: 0,
					destinationCount: 2,
					superseded: false,
					customized: true,
					scheduledAtUtc: new Date('2026-08-31T18:30:00.000Z'),
					scheduledAtLocal: '2026-08-31T20:30:00+02:00',
					timeZone: 'Europe/Paris',
				},
			],
			nextCursor: null,
		});
		renderPage();

		const badge = (
			await screen.findAllByTestId('tenant-posts-customized-badge')
		)[0]!;
		expect(badge.textContent).toBe('Customized');
		expect(
			badge.closest('tr')?.textContent?.includes('@tailored.example'),
		).toBe(true);
	});
});

describe('TenantPostsQueuePage cancelling a schedule', () => {
	test('a viewer who may not publish sees no menu button', async () => {
		renderPage();
		await screen.findByText('A real scheduled post');

		expect(screen.queryByTestId('tenant-schedule-actions-pub-1')).toBeNull();
	});

	test('a scheduled row cancels the whole post, a paused row shows why it cannot', async () => {
		mocks.mayPublish = true;
		mocks.postPublications.mockResolvedValue({
			data: [
				{
					publicationId: 'pub-1',
					accountDisplayHandle: '@publy.example',
					status: 'scheduled',
					scheduledAtUtc: new Date('2026-08-31T18:30:00.000Z'),
					scheduledAtLocal: '2026-08-31T20:30:00+02:00',
					timeZone: 'Europe/Paris',
				},
				{
					publicationId: 'pub-3',
					accountDisplayHandle: '@hidden-by-paging.example',
					status: 'published',
					scheduledAtUtc: new Date('2026-08-31T18:30:00.000Z'),
					scheduledAtLocal: '2026-08-31T20:30:00+02:00',
					timeZone: 'Europe/Paris',
				},
			],
		});
		renderPage();
		await screen.findByText('A real scheduled post');

		fireEvent.click(screen.getByTestId('tenant-schedule-actions-pub-2'));
		expect(
			(
				await screen.findByRole('menuitem', { name: CANCEL_ENTRY })
			).getAttribute('aria-disabled'),
		).toBe('true');
		fireEvent.keyDown(document.activeElement ?? document.body, {
			key: 'Escape',
		});

		fireEvent.click(screen.getByTestId('tenant-schedule-actions-pub-1'));
		fireEvent.click(
			await screen.findByRole('menuitem', { name: CANCEL_ENTRY }),
		);
		const accounts = await screen.findByTestId(
			'tenant-cancel-schedule-accounts',
		);

		expect(
			within(accounts).getByText('@hidden-by-paging.example'),
		).toBeTruthy();
		expect(within(accounts).getAllByRole('listitem')).toHaveLength(2);
	});
});

describe('TenantPostsQueuePage changing a date', () => {
	test('a scheduled row opens the date drawer with every account of the post', async () => {
		mocks.mayPublish = true;
		mocks.postPublications.mockResolvedValue({
			data: [
				{
					publicationId: 'pub-1',
					accountDisplayHandle: '@publy.example',
					status: 'scheduled',
					scheduledAtUtc: new Date('2026-08-31T18:30:00.000Z'),
					scheduledAtLocal: '2026-08-31T20:30:00+02:00',
					timeZone: 'Europe/Paris',
				},
				{
					publicationId: 'pub-3',
					accountDisplayHandle: '@hidden-by-paging.example',
					status: 'scheduled',
					scheduledAtUtc: new Date('2026-08-31T18:30:00.000Z'),
					scheduledAtLocal: '2026-08-31T20:30:00+02:00',
					timeZone: 'Europe/Paris',
				},
			],
		});
		renderPage();
		await screen.findByText('A real scheduled post');

		fireEvent.click(screen.getByTestId('tenant-schedule-actions-pub-1'));
		fireEvent.click(
			await screen.findByRole('menuitem', { name: CHANGE_ENTRY }),
		);
		const accounts = await screen.findByTestId('tenant-move-schedule-accounts');

		expect(within(accounts).getAllByRole('listitem')).toHaveLength(2);
		expect(screen.getByTestId('tenant-move-schedule-drawer')).toBeTruthy();
	});
});

describe('TenantPostsQueuePage on a phone', () => {
	beforeEach(() => stubWindowWidth(390));
	afterEach(() => vi.unstubAllGlobals());

	test('a card has the cancel menu for who may publish, and none otherwise', async () => {
		mocks.mayPublish = true;
		const view = renderPage();
		const cards = await screen.findByTestId(
			'tenant-posts-queue-table-phone-cards',
		);
		expect(
			within(cards).getByTestId('tenant-schedule-actions-pub-1'),
		).toBeTruthy();
		view.unmount();

		mocks.mayPublish = false;
		renderPage();
		const plain = await screen.findByTestId(
			'tenant-posts-queue-table-phone-cards',
		);
		expect(
			within(plain).queryByTestId('tenant-schedule-actions-pub-1'),
		).toBeNull();
	});

	test('shows each publication as a card, no table, and no Sort button', async () => {
		renderPage();

		const cards = await screen.findByTestId(
			'tenant-posts-queue-table-phone-cards',
		);
		expect(screen.queryByRole('grid')).toBeNull();
		expect(within(cards).getByText('A real scheduled post')).toBeTruthy();
		expect(within(cards).getByText('@publy.example')).toBeTruthy();
		expect(
			within(cards).getByText('Paused after account disconnect'),
		).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'list-sorted-by' })).toBeNull();
	});
});
