/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { TestLabelMap } from '~/lib/testing/test-label-map';

import type { OwnSessionResult } from '@org/client-ts/models/index';

const mocks = vi.hoisted(() => ({
	query: {
		data: undefined as unknown,
		dataUpdatedAt: 0,
		isPending: false,
		isLoading: false,
		isFetching: false,
		isError: false,
		error: null as Error | null,
		refetch: vi.fn<() => Promise<void>>(),
	},
}));

vi.mock('~/lib/query/tenant-account-sessions', async (importActual) => ({
	...(await importActual<
		typeof import('~/lib/query/tenant-account-sessions')
	>()),
	useOwnSessionsQuery: () => mocks.query,
}));

const LABELS: TestLabelMap = {
	'active-sessions': 'Active sessions',
	'session-active-now': 'Active now',
	'this-session': 'This session',
	'device-browser-on-os': '{{browser}} on {{os}}',
	'device-mobile-app': 'PublyApp mobile app',
	'device-unknown': 'Unknown device',
	'own-sessions-impersonation-refused':
		'Sessions cannot be managed while impersonating',
};

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, string>) =>
			(LABELS[key.replace(/^(common|account):/, '')] ?? key)
				.replace('{{device}}', options?.device ?? '')
				.replace('{{browser}}', options?.browser ?? '')
				.replace('{{os}}', options?.os ?? ''),
		i18n: {
			language: 'en',
			exists: (key: string) => key in LABELS,
			t: (key: string) => LABELS[key] ?? key,
		},
	}),
}));

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { SessionsCard } from './_sessions-card';

const NOW = new Date('2026-12-17T12:00:00Z');
const CHROME =
	'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const SAFARI_IPHONE =
	'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1';

const session = (
	id: string,
	overrides: Partial<OwnSessionResult>,
): OwnSessionResult => ({
	id,
	lastSeenAt: new Date(NOW.getTime() - 2 * 60 * 60 * 1000),
	userAgent: SAFARI_IPHONE,
	...overrides,
});

const CURRENT = session('s-current', {
	isCurrent: true,
	lastSeenAt: NOW,
	userAgent: CHROME,
});
const OTHER = session('s-other', { userAgent: SAFARI_IPHONE });

const withSessions = (...sessions: OwnSessionResult[]) => {
	mocks.query.data = sessions;
	mocks.query.dataUpdatedAt = NOW.getTime();
};

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
	mocks.query.data = undefined;
	mocks.query.isError = false;
	mocks.query.error = null;
});

describe('SessionsCard', () => {
	test('lists each session with its device and last activity, current one marked, with the count in the header', () => {
		withSessions(CURRENT, OTHER);
		render(<SessionsCard tenantId="tenant-1" />);

		expect(screen.getByText('Active sessions · 2')).toBeTruthy();
		const rows = screen.getAllByTestId('tenant-account-session-row');
		expect(within(rows[0]!).getByText('Chrome on Windows')).toBeTruthy();
		expect(within(rows[0]!).getByText('Active now')).toBeTruthy();
		expect(within(rows[0]!).getByText('This session')).toBeTruthy();
		expect(within(rows[1]!).getByText('Safari on iPhone')).toBeTruthy();
		expect(within(rows[1]!).getByText('2 hours ago')).toBeTruthy();
		expect(screen.queryByText(/approximate/i)).toBeNull();
	});

	test('an unknown user agent reads « Unknown device »', () => {
		withSessions(CURRENT, session('s-x', { userAgent: null }));
		render(<SessionsCard tenantId="tenant-1" />);

		expect(screen.getByText('Unknown device')).toBeTruthy();
	});

	test('a failed re-read shows no stale count', () => {
		withSessions(CURRENT, OTHER);
		mocks.query.isError = true;
		mocks.query.error = Object.assign(new Error('boom'), {
			responseStatusCode: 500,
		});
		render(<SessionsCard tenantId="tenant-1" />);

		expect(screen.getByText('Active sessions')).toBeTruthy();
		expect(screen.queryByText(/·/)).toBeNull();
	});

	test('a list refused under impersonation says the API cause', () => {
		mocks.query.isError = true;
		mocks.query.error = Object.assign(new Error('refused'), {
			responseStatusCode: 403,
			translationKey: 'own-sessions-impersonation-refused',
		});
		render(<SessionsCard tenantId="tenant-1" />);

		expect(
			screen.getByText('Sessions cannot be managed while impersonating'),
		).toBeTruthy();
	});

	test('shows no row while the list is loading', () => {
		mocks.query.isPending = true;
		mocks.query.isLoading = true;
		render(<SessionsCard tenantId="tenant-1" />);

		expect(screen.queryAllByTestId('tenant-account-session-row')).toHaveLength(
			0,
		);
		expect(screen.getByText('Active sessions')).toBeTruthy();
		mocks.query.isPending = false;
		mocks.query.isLoading = false;
	});
});
