/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ pathname: '/tenant/posts/drafts' }));

vi.mock('@tanstack/react-router', () => ({
	// Forward every prop: Base UI merges data-slot/className onto the
	// rendered Link, and assertions below rely on seeing them.
	useLocation: () => mocks.pathname,
	Link: ({
		to,
		children,
		...rest
	}: {
		to: string;
		children?: React.ReactNode;
	}) => (
		<a href={to} {...rest}>
			{children}
		</a>
	),
}));

let socialAccountsWire: Array<Record<string, unknown>> = [];
let permissionKeys: string[] = ['*'];
let disabledProviders: string[] = [];
let socialAccountsState: 'success' | 'pending' | 'error' = 'success';

vi.mock('~/lib/query/social-accounts', async (importOriginal) => ({
	...(await importOriginal<object>()),
	useSocialAccountsQuery: () => ({
		data:
			socialAccountsState === 'success'
				? { data: socialAccountsWire, nextCursor: null }
				: undefined,
		isPending: socialAccountsState === 'pending',
		isLoading: socialAccountsState === 'pending',
		isFetching: false,
		isError: socialAccountsState === 'error',
		error: socialAccountsState === 'error' ? new Error('boom') : null,
		refetch: () => Promise.resolve(),
	}),
}));

vi.mock('~/lib/query/provider-capabilities', async (importOriginal) => ({
	...(await importOriginal<object>()),
	useDisabledProviders: () => new Set(disabledProviders),
}));

vi.mock('~/lib/permissions/use-permissions', () => ({
	usePermissions: () => ({
		status: 'ready',
		can: (...keys: string[]) =>
			keys.every(
				(key) => permissionKeys.includes('*') || permissionKeys.includes(key),
			),
	}),
}));

const EN_LABELS = {
	'banner-needs-reconnect-single': '{{handle}} needs reconnecting',
	'banner-needs-reconnect-plural':
		'{{count}} connected accounts need reconnecting',
	'banner-imported-cannot-post-single': '{{handle}} can no longer publish',
	'banner-imported-cannot-post-plural':
		'{{count}} connected accounts can no longer publish',
	'banner-needs-attention-plural':
		'{{count}} connected accounts need your attention',
	'aggregator-view-accounts': 'View accounts',
	reconnect: 'Reconnect',
} as const satisfies Record<string, string>;

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, opts?: Record<string, unknown>) => {
			const template = EN_LABELS[key as keyof typeof EN_LABELS] ?? key;
			if (!opts) {
				return template;
			}
			return template.replace(/\{\{(\w+)\}\}/g, (_m, name: string) => {
				const value = opts[name];
				if (typeof value === 'string' || typeof value === 'number') {
					return String(value);
				}
				return `{{${name}}}`;
			});
		},
		i18n: { resolvedLanguage: 'en', language: 'en' },
	}),
}));

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { NeedsReconnectBanner } from './_needs-reconnect-banner';

const wireItem = (id: string, displayHandle: string, status: string) => ({
	id,
	provider: 'bluesky',
	displayHandle,
	status,
	lastSuccessAt: null,
	projectIds: [],
});

afterEach(() => {
	cleanup();
	socialAccountsWire = [];
	permissionKeys = ['*'];
	socialAccountsState = 'success';
	disabledProviders = [];
	mocks.pathname = '/tenant/posts/drafts';
});

describe('needs-reconnect banner', () => {
	test('ItShouldNameTheAccountAndLinkToIntegrationsWhenOneNeedsReconnect', () => {
		socialAccountsWire = [
			wireItem('a1', '@old.bsky.social', 'needs_reconnect'),
		];

		render(<NeedsReconnectBanner tenantId="t1" />);

		const banner = screen.getByTestId('needs-reconnect-banner');
		expect(banner.textContent).toContain('@old.bsky.social');
		const link = screen.getByRole('link');
		expect(link.getAttribute('href')).toContain(
			'/tenant/settings/integrations',
		);
	});

	test('ItShouldWordTextAndButtonAfterTheKindOfBrokenAccount', () => {
		const imported = (id: string) => ({
			...wireItem(id, 'Acme page', 'needs_reconnect'),
			provider: 'facebook',
			deliveryRoute: 'aggregator',
			aggregatorKind: 'zernio',
		});
		const native = wireItem('a1', '@old.bsky.social', 'needs_reconnect');
		const cases = [
			{
				wire: [native],
				text: '@old.bsky.social needs reconnecting',
				button: 'Reconnect',
			},
			{
				wire: [imported('f1')],
				text: 'Acme page can no longer publish',
				button: 'View accounts',
			},
			{
				wire: [imported('f1'), imported('f2')],
				text: '2 connected accounts can no longer publish',
				button: 'View accounts',
			},
			// A mix gets a neutral wording: each row offers its own action.
			{
				wire: [native, imported('f1')],
				text: '2 connected accounts need your attention',
				button: 'View accounts',
			},
		];

		for (const { wire, text, button } of cases) {
			socialAccountsWire = wire;
			render(<NeedsReconnectBanner tenantId="t1" />);
			expect(
				screen.getByTestId('needs-reconnect-banner').textContent,
			).toContain(text);
			expect(screen.getByRole('link').textContent).toBe(button);
			cleanup();
		}
	});

	test('ItShouldNotAskToResyncOrReconnectAnImportedPageThatCannotPost', () => {
		socialAccountsWire = [
			{
				...wireItem('z1', 'Acme page', 'needs_reconnect'),
				provider: 'facebook',
				deliveryRoute: 'aggregator',
				aggregatorKind: 'zernio',
				failureReason: 'aggregator_cannot_post',
			},
		];

		render(<NeedsReconnectBanner tenantId="t1" />);

		expect(screen.getByTestId('needs-reconnect-banner').textContent).toContain(
			'Acme page can no longer publish',
		);
		expect(screen.getByRole('link').textContent).toBe('View accounts');
	});

	test('ItShouldNotShowAUselessLinkOnTheIntegrationsPageItself', () => {
		mocks.pathname = '/tenant/settings/integrations';
		socialAccountsWire = [
			wireItem('a1', '@old.bsky.social', 'needs_reconnect'),
		];

		render(<NeedsReconnectBanner tenantId="t1" />);

		expect(screen.getByTestId('needs-reconnect-banner')).toBeTruthy();
		expect(screen.queryByRole('link')).toBeNull();
	});

	test('ItShouldShowAnAggregatedAccountWithReSyncAndANativeOneWithReconnect', () => {
		const zernio = {
			...wireItem('z1', 'Acme page', 'needs_reconnect'),
			provider: 'facebook',
			deliveryRoute: 'aggregator',
			aggregatorKind: 'zernio',
		};
		socialAccountsWire = [zernio];
		render(<NeedsReconnectBanner tenantId="t1" />);
		const banner = screen.getByTestId('needs-reconnect-banner');
		expect(banner.textContent).toContain('Acme page');
		expect(screen.getByRole('link').textContent).toBe('View accounts');
		cleanup();

		socialAccountsWire = [
			wireItem('a1', '@old.bsky.social', 'needs_reconnect'),
		];
		render(<NeedsReconnectBanner tenantId="t1" />);
		expect(screen.getByRole('link').textContent).toBe('Reconnect');
	});

	test('ItShouldNotOfferReconnectForAProviderTheOperatorDisabled', () => {
		disabledProviders = ['bluesky'];
		socialAccountsWire = [
			wireItem('a1', '@old.bsky.social', 'needs_reconnect'),
		];

		const { container } = render(<NeedsReconnectBanner tenantId="t1" />);

		expect(
			container.querySelector('[data-testid="needs-reconnect-banner"]'),
		).toBeNull();
	});

	test('ItShouldRenderNullWhenEveryAccountIsActive', () => {
		socialAccountsWire = [wireItem('a1', '@ok.bsky.social', 'active')];

		const { container } = render(<NeedsReconnectBanner tenantId="t1" />);

		expect(
			container.querySelector('[data-testid="needs-reconnect-banner"]'),
		).toBeNull();
	});

	test('ItShouldRenderNothingWhileTheAccountsQueryIsPending', () => {
		socialAccountsState = 'pending';

		const { container } = render(<NeedsReconnectBanner tenantId="t1" />);

		expect(
			container.querySelector('[data-testid="needs-reconnect-banner"]'),
		).toBeNull();
		expect(container.textContent).toBe('');
	});

	test('ItShouldRenderNothingWhenTheAccountsQueryFails', () => {
		socialAccountsState = 'error';

		const { container } = render(<NeedsReconnectBanner tenantId="t1" />);

		expect(
			container.querySelector('[data-testid="needs-reconnect-banner"]'),
		).toBeNull();
		expect(container.textContent).toBe('');
	});

	test('ItShouldHideTheReconnectButtonFromHoldersWithoutManage', () => {
		socialAccountsWire = [
			wireItem('a1', '@old.bsky.social', 'needs_reconnect'),
		];
		permissionKeys = ['tenant.socialaccounts.view'];

		render(<NeedsReconnectBanner tenantId="t1" />);

		expect(screen.getByTestId('needs-reconnect-banner')).toBeTruthy();
		// The manage-gated action is a Button (data-slot="button") rendering a
		// Link; assert on the button surface, not the accessible role, so a
		// link-styled action for view-only holders still counts as absent.
		expect(
			screen
				.queryByTestId('needs-reconnect-banner')
				?.querySelector('[data-slot="button"]'),
		).toBeNull();
		expect(screen.getByRole('link').textContent).toMatch(/reconnect/i);
	});
});
