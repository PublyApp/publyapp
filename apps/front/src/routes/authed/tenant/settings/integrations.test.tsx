/**
 * @vitest-environment jsdom
 */
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { routeComponent } from '~/__tests__/support/render-route';
import type { TestLabelMap } from '~/lib/testing/test-label-map';

const mocks = vi.hoisted(() => ({
	mastodonDenied: false,
	mismatch: null as {
		expectedHandle: string;
		actualHandle: string;
		provider: 'mastodon' | 'pixelfed';
		instance: string;
	} | null,
	// Providers the operator switched off (GET /publishing/capabilities).
	disabledProviders: [] as string[],
	needsReconnectAccounts: [] as Array<{
		id: string;
		displayHandle: string;
		provider: string;
		lastError: string | null;
	}>,
	// GET /aggregators: the display names behind « via {name} » and re-sync.
	aggregatorsWire: [] as unknown[],
	aggregatorsPending: false,
	aggregatorsError: false,
	resyncPending: false,
	importAccounts:
		vi.fn<
			(input: {
				tenantId: string;
				kind: string;
				accounts: Array<{ id: string; label: string }>;
				aggregatorName: string;
			}) => void
		>(),
}));

vi.mock('@tanstack/react-router', () => ({
	createFileRoute: () => (options: Record<string, unknown>) => ({
		...options,
		options,
	}),
}));

let socialAccountsWire: Array<Record<string, unknown>> = [];
let socialAccountsPending = false;
let socialAccountsError = false;
let permissionKeys: string[] = ['*'];

// Spread the REAL module and override only the network seam, so the page
// still exercises the true row mapper.
vi.mock('~/lib/query/social-accounts', async (importOriginal) => ({
	...(await importOriginal<object>()),
	useSocialAccountsQuery: () => ({
		// Real TanStack semantics: the first page in flight has NO data yet.
		data:
			socialAccountsPending || socialAccountsError
				? undefined
				: { data: socialAccountsWire, nextCursor: null },
		isPending: socialAccountsPending,
		isError: socialAccountsError,
		refetch: () => Promise.resolve(),
	}),
}));

// The page reads the needs-reconnect list through
// `useNeedsReconnectAccountsQuery`; the mock pins the resolved payload the
// same way the sibling settings tests pin their query hooks.
vi.mock('~/lib/query/tenants-for-picker', async (importOriginal) => ({
	...(await importOriginal<object>()),
	useResolvedWorkspaceTenantId: () => 't1',
}));

vi.mock('~/lib/query/aggregators', async (importOriginal) => ({
	...(await importOriginal<object>()),
	useResyncAggregatorAccountMutation: () => ({
		mutate: mocks.importAccounts,
		isPending: mocks.resyncPending,
	}),
	useIsResyncing: () => mocks.resyncPending,
	useAggregatorsQuery: () => ({
		data:
			mocks.aggregatorsPending || mocks.aggregatorsError
				? undefined
				: { aggregators: mocks.aggregatorsWire },
		isPending: mocks.aggregatorsPending,
		isLoading: mocks.aggregatorsPending,
		isFetching: mocks.aggregatorsPending,
		isError: mocks.aggregatorsError,
		error: mocks.aggregatorsError ? new Error('aggregators unavailable') : null,
		refetch: vi.fn<() => void>(),
	}),
}));

vi.mock('~/lib/query/needs-reconnect-accounts', async () => {
	const actual = await vi.importActual<
		typeof import('~/lib/query/needs-reconnect-accounts')
	>('~/lib/query/needs-reconnect-accounts');

	return {
		...actual,
		useNeedsReconnectAccountsQuery: () => ({
			data: {
				accounts: mocks.needsReconnectAccounts.map((account) => ({
					...account,
				})),
			},
			isSuccess: true,
			refetch: vi.fn<() => Promise<void>>(),
		}),
	};
});

vi.mock('~/lib/query/provider-capabilities', async (importOriginal) => ({
	...(await importOriginal<object>()),
	useDisabledProviders: () => new Set(mocks.disabledProviders),
}));

vi.mock('~/lib/query/tenant-projects', async (importOriginal) => ({
	...(await importOriginal<object>()),
	useTenantProjectsQuery: () => ({
		data: {},
		isPending: false,
		isLoading: false,
		isFetching: false,
		isError: false,
		error: null,
		refetch: vi.fn<() => Promise<void>>(),
	}),
	toTenantProjectItems: () => [{ id: 'p1', name: 'Acme' }],
}));

vi.mock('~/lib/permissions/use-permissions', () => ({
	usePermissions: () => ({
		status: 'ready',
		can: (...keys: string[]) =>
			keys.every(
				(key) => permissionKeys.includes(key) || permissionKeys.includes('*'),
			),
	}),
}));

// Wiring tests stop at this seam: the drawer/dialog own their behaviour in
// dedicated suites (they need a QueryClient for their mutations).
vi.mock('./_aggregators-card', () => ({
	AggregatorsCard: () => <div data-testid="aggregators-card-stub" />,
}));

vi.mock('./_bluesky-connect-drawer', () => ({
	BlueskyConnectDrawer: ({ mode, open }: { mode: string; open: boolean }) =>
		open
			? createElement('div', { 'data-testid': `bluesky-${mode}-drawer` })
			: null,
}));
vi.mock('./_mastodon-connect-drawer', () => ({
	MastodonConnectDrawer: ({
		open,
		account,
		provider,
	}: {
		open: boolean;
		account?: { displayHandle: string };
		provider?: string;
	}) =>
		open
			? createElement(
					'div',
					{ 'data-testid': 'mastodon-drawer-stub' },
					`${provider ?? 'mastodon'}:${account?.displayHandle ?? 'connect'}`,
				)
			: null,
}));
vi.mock('./_discord-connect-drawer', () => ({
	DiscordConnectDrawer: ({
		open,
		account,
	}: {
		open: boolean;
		account?: { displayHandle: string };
	}) =>
		open
			? createElement(
					'div',
					{ 'data-testid': 'discord-drawer-stub' },
					account?.displayHandle ?? 'connect',
				)
			: null,
}));
vi.mock('./_use-mastodon-callback', () => ({
	useMastodonCallback: () => ({
		denied: mocks.mastodonDenied,
		mismatch: mocks.mismatch,
		dismissMismatch: vi.fn<() => void>(),
	}),
	validateMastodonCallbackSearch: () => ({}),
}));
vi.mock('./_visibility-drawer', () => ({
	VisibilityDrawer: ({
		account,
	}: {
		account: { displayHandle: string } | null;
	}) =>
		account
			? createElement(
					'div',
					{ 'data-testid': 'visibility-drawer-stub' },
					account.displayHandle,
				)
			: null,
}));
vi.mock('./_reconnect-mismatch-dialog', () => ({
	ReconnectMismatchDialog: ({
		mismatch,
	}: {
		mismatch: { expectedHandle: string; actualHandle: string } | null;
	}) =>
		mismatch
			? createElement(
					'div',
					{ role: 'alertdialog', 'data-testid': 'mismatch-dialog-stub' },
					`${mismatch.actualHandle} != ${mismatch.expectedHandle}`,
				)
			: null,
}));
vi.mock('./_disconnect-dialog', () => ({
	DisconnectDialog: ({
		isOpen,
		account,
	}: {
		isOpen: boolean;
		account: { displayHandle: string };
	}) =>
		isOpen
			? createElement(
					'div',
					{ role: 'alertdialog', 'data-testid': 'disconnect-dialog-stub' },
					account.displayHandle,
				)
			: null,
}));

const EN_LABELS: TestLabelMap = {
	integrations: 'Integrations',
	'integrations-list-title': 'Connected accounts',
	'integrations-empty-title': 'No connected accounts yet',
	'integrations-empty-description':
		'Connect an account to start publishing from your projects.',
	'integrations-load-failed': 'Connected accounts could not be loaded',
	'integrations-load-failed-description':
		'The connected accounts list could not be loaded. Try again.',
	'connect-bluesky': 'Connect Bluesky',
	'connect-mastodon': 'Connect Mastodon',
	'connect-pixelfed': 'Connect Pixelfed',
	'connect-discord': 'Connect Discord',
	'provider-pixelfed': 'Pixelfed',
	'provider-discord': 'Discord',
	'mastodon-authorization-denied': 'Mastodon authorization was cancelled.',
	'provider-mastodon': 'Mastodon',
	'provider-facebook': 'Facebook',
	'provider-instagram': 'Instagram',
	reconnect: 'Reconnect',
	'aggregator-resync': 'Re-sync',
	'aggregator-resyncing': 'Re-syncing…',
	'via-aggregator': 'via {{name}}',
	disconnect: 'Disconnect',
	'provider-bluesky': 'Bluesky',
	'settings:status-active': 'Active',
	'settings:status-needs-reconnect': 'Needs reconnect',
	'settings:status-revoked': 'Disconnected',
	'last-success-never': 'Never connected successfully',
	'visible-in-all-projects': 'Visible in: all projects',
	'visible-in-projects': 'Visible in: {{names}}',
	'col-handle': 'Handle',
	'col-provider': 'Provider',
	'col-last-success': 'Last success',
	'col-visible-in': 'Visible in',
	'col-visibility': 'Visibility',
	'visibility-action': 'Default visibility',
	'visibility-public': 'Public',
	'visibility-unlisted': 'Unlisted',
	'visibility-private': 'Followers only',
	retry: 'Retry',
	// Placeholder cards kept from the pre-C3 screen (develop side).
	'common:connected': 'Connected',
	'common:available-integrations': 'Available integrations',
	'common:api-access': 'API access',
	'available-integrations-coming-later-title':
		'Available integrations are coming later',
	'available-integrations-coming-later-description':
		'The integrations catalog will appear here once the integrations API ships.',
	'api-access-coming-later-title': 'API keys and webhooks are coming later',
	'api-access-coming-later-description':
		'API keys and webhook configuration will appear here once the integrations API ships.',
	'read-only': 'Read only',
	// social-accounts namespace (rendered by the embedded reconnect banner)
	'reconnect-banner-title': '{{handle}} needs reconnection',
	'reconnect-banner-description':
		'{{handle}} stopped working and its scheduled posts were paused.',
	'reconnect-banner-more': '+{{count}} more account(s)',
	'reconnect-banner-button': 'Reconnect',
	'reconnect-banner-contact-admin':
		'Ask someone with manage access to reconnect this account.',
};

const translate = (key: string, options?: Record<string, unknown>): string => {
	// Like i18next, resolve a namespace-qualified key (`settings:foo`) by its bare key.
	const bareKey = key.slice(key.indexOf(':') + 1);
	const template = EN_LABELS[key] ?? EN_LABELS[bareKey] ?? key;
	if (!options) {
		return template;
	}

	return template.replace(/\{\{(\w+)\}\}/g, (_match, name: string) =>
		typeof options[name] === 'string' ? options[name] : `{{${name}}}`,
	);
};

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: translate,
		i18n: { resolvedLanguage: 'en', language: 'en' },
	}),
}));

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { Route } from './integrations';

const TenantSettingsIntegrationsPage = routeComponent(Route);

const activeAccount = {
	id: 'a1',
	provider: 'bluesky',
	externalAccountId: 'did:plc:a1',
	displayHandle: '@team.bsky.social',
	status: 'active',
	lastSuccessAt: '2026-08-25T10:00:00Z',
	lastError: null,
	projectIds: ['p1'],
};

const needsReconnectAccount = {
	id: 'a2',
	provider: 'bluesky',
	externalAccountId: 'did:plc:a2',
	displayHandle: '@old.bsky.social',
	status: 'needs_reconnect',
	lastSuccessAt: null,
	lastError: 'Invalid credentials',
	projectIds: [],
};

const setViewportWidth = (width: number): void => {
	Object.defineProperty(window, 'innerWidth', {
		configurable: true,
		value: width,
	});
};

// The table hides secondary columns below a viewport width: tests that read
// them render on a wide screen.
beforeEach(() => {
	setViewportWidth(1920);
});

afterEach(() => {
	setViewportWidth(1024);
	cleanup();
	vi.clearAllMocks();
	mocks.disabledProviders = [];
	socialAccountsWire = [];
	socialAccountsPending = false;
	socialAccountsError = false;
	permissionKeys = ['*'];
	mocks.needsReconnectAccounts = [];
	mocks.aggregatorsWire = [];
	mocks.aggregatorsPending = false;
	mocks.aggregatorsError = false;
	mocks.resyncPending = false;
});

describe('TenantSettingsIntegrationsPage', () => {
	test('ItShouldTellTwoSimilarlyNamedAccountsApartOnAPhone', () => {
		setViewportWidth(390);
		socialAccountsWire = [
			{
				...activeAccount,
				id: 'f1',
				provider: 'facebook',
				displayHandle: 'Acme',
			},
			{
				...activeAccount,
				id: 'i1',
				provider: 'instagram',
				displayHandle: 'Acme',
			},
		];
		render(<TenantSettingsIntegrationsPage />);

		const table = screen.getByTestId('tenant-settings-social-accounts-table');
		// The network and status columns are folded away on a phone...
		expect(within(table).queryByText('Provider')).toBeNull();
		expect(within(table).getAllByTestId('status-pill-active')).toHaveLength(2);
		// ...so each name carries its own network and status underneath.
		const names = within(table).getAllByText('Acme');
		const cellOf = (index: number): HTMLElement => {
			const cell = names[index]?.parentElement;
			if (!cell) {
				throw new Error('missing account cell');
			}
			return cell;
		};
		const first = cellOf(0);
		const second = cellOf(1);
		expect(within(first).getByText('Facebook')).toBeTruthy();
		// The line under the name is hidden from 768 px, where the columns show.
		expect(
			within(first).getByText('Facebook').parentElement?.className,
		).toContain('md:hidden');
		expect(within(first).queryByText('Instagram')).toBeNull();
		expect(within(first).getByText('Active')).toBeTruthy();
		expect(within(second).getByText('Instagram')).toBeTruthy();
		expect(within(second).queryByText('Facebook')).toBeNull();
	});

	test('ItShouldShowTheFailureCauseUnderTheNameOnAPhone', () => {
		setViewportWidth(390);
		mocks.aggregatorsWire = [
			{
				kind: 'zernio',
				displayName: 'Zernio',
				keyHelpUrl: '',
				supportedPlatforms: ['facebook'],
				connection: { status: 'active', keyHint: 'a1b2' },
			},
		];
		socialAccountsWire = [
			{
				...activeAccount,
				id: 'f9',
				provider: 'facebook',
				externalAccountId: 'zr-9',
				displayHandle: 'Acme page',
				status: 'needs_reconnect',
				lastError: 'Zernio says the page was disconnected',
				deliveryRoute: 'aggregator',
				aggregatorKind: 'zernio',
			},
		];
		render(<TenantSettingsIntegrationsPage />);

		const cause = screen.getByTestId('failure-cause-f9');
		expect(cause.textContent).toBe('Zernio says the page was disconnected');
		// The status column is hidden: the cause sits in the line under the name.
		expect(cause.closest('td')).toBe(
			screen.getByText('Acme page').closest('td'),
		);
	});

	test('ItShouldFoldSecondaryColumnsOnALaptopToKeepVisibleInReadable', () => {
		setViewportWidth(1280);
		socialAccountsWire = [activeAccount];
		render(<TenantSettingsIntegrationsPage />);

		const table = screen.getByTestId('tenant-settings-social-accounts-table');
		expect(within(table).getByText('Visible in')).toBeTruthy();
		expect(within(table).queryByText('Visibility')).toBeNull();
		expect(within(table).queryByText('Last success')).toBeNull();
	});

	test('ItShouldRenderConnectedAccountRowsWithStatusTonesWhenListHasAccounts', () => {
		socialAccountsWire = [activeAccount, needsReconnectAccount];
		render(<TenantSettingsIntegrationsPage />);

		const table = screen.getByTestId('tenant-settings-social-accounts-table');
		expect(within(table).getByText('@team.bsky.social')).toBeTruthy();
		expect(within(table).getByText('@old.bsky.social')).toBeTruthy();

		// StatusPill puts data-tone on .publy-status-pill; the testid span sits
		// inside it. Epic C §3 tones: active green, needs_reconnect orange.
		const activePill = screen
			.getAllByTestId('status-pill-active')[0]
			?.closest<HTMLElement>('[data-tone]');
		expect(activePill?.getAttribute('data-tone')).toBe('success');

		const warnPill = screen
			.getAllByTestId('status-pill-needs-reconnect')[0]
			?.closest<HTMLElement>('[data-tone]');
		expect(warnPill?.getAttribute('data-tone')).toBe('warning');
	});

	test('ItShouldShowTheEmptyStateWhenNoAccountsAreConnected', () => {
		socialAccountsWire = [];
		render(<TenantSettingsIntegrationsPage />);

		expect(
			screen.getByTestId('tenant-settings-connected-integrations-empty'),
		).toBeTruthy();
	});

	test('ItShouldShowProviderAndVisibilityColumnsPerSpec', () => {
		socialAccountsWire = [activeAccount];
		render(<TenantSettingsIntegrationsPage />);

		expect(screen.getAllByText('Bluesky')).toHaveLength(2); // column + line under the name
		// p1 maps to the mocked project labelled Acme.
		expect(screen.getByText('Visible in: Acme')).toBeTruthy();

		socialAccountsWire = [needsReconnectAccount];
		cleanup();
		render(<TenantSettingsIntegrationsPage />);
		expect(screen.getByText('Visible in: all projects')).toBeTruthy();
		expect(screen.getByText('Never connected successfully')).toBeTruthy();
	});

	test('ItShouldShowTheLoadingSkeletonWhileTheListIsPending', () => {
		socialAccountsPending = true;
		render(<TenantSettingsIntegrationsPage />);

		expect(
			screen.getByTestId('tenant-settings-social-accounts-table-loading'),
		).toBeTruthy();
	});

	test('ItShouldHideRowActionsForViewOnlyHolders', () => {
		socialAccountsWire = [activeAccount];
		permissionKeys = ['tenant.socialaccounts.view'];
		render(<TenantSettingsIntegrationsPage />);

		expect(screen.getByText('@team.bsky.social')).toBeTruthy();
		expect(screen.queryAllByTestId(/^social-account-actions-/).length).toBe(0);

		permissionKeys = ['*'];
		cleanup();
		render(<TenantSettingsIntegrationsPage />);
		expect(screen.getAllByTestId(/^social-account-actions-/).length).toBe(1);
	});

	test('ItShouldHideConnectButtonForViewOnlyHolders', () => {
		socialAccountsWire = [];
		// tenant.socialaccounts.view only — no manage permission.
		permissionKeys = ['tenant.socialaccounts.view'];
		render(<TenantSettingsIntegrationsPage />);

		// The Connect trigger must not appear for a read-only holder.
		// Offering a command the server will refuse is a lying interface.
		expect(
			screen.queryByRole('button', { name: /connect bluesky/i }),
		).toBeNull();
	});

	// Wiring proof: the Connect trigger opens the drawer in connect mode.
	test('ItShouldOpenTheConnectDrawerFromTheConnectTrigger', async () => {
		const user = userEvent.setup();
		socialAccountsWire = [];
		render(<TenantSettingsIntegrationsPage />);

		await user.click(screen.getByRole('button', { name: /connect bluesky/i }));

		expect(screen.getByTestId('bluesky-connect-drawer')).toBeTruthy();
	});

	// Wiring proof: row actions open the RECONNECT drawer (mode flows through;
	// the locked-handle behaviour belongs to the drawer's own suite).
	test('ItShouldOpenTheReconnectDrawerWithLockedHandleFromRowActions', async () => {
		socialAccountsWire = [needsReconnectAccount];
		render(<TenantSettingsIntegrationsPage />);

		fireEvent.click(screen.getByTestId('social-account-actions-a2'));
		const item = await screen.findByRole('menuitem', { name: /reconnect/i });
		fireEvent.click(item);

		await waitFor(() =>
			expect(screen.getByTestId('bluesky-reconnect-drawer')).toBeTruthy(),
		);
	});

	// Wiring proof: row actions pass the RIGHT ACCOUNT to the confirmation.
	test('ItShouldOpenTheDisconnectConfirmationFromRowActions', async () => {
		socialAccountsWire = [needsReconnectAccount];
		render(<TenantSettingsIntegrationsPage />);

		fireEvent.click(screen.getByTestId('social-account-actions-a2'));
		const item = await screen.findByRole('menuitem', { name: /disconnect/i });
		fireEvent.click(item);

		const dialog = screen.getByRole('alertdialog');
		expect(dialog.textContent).toContain('@old.bsky.social');
	});

	test('renders the section headers of the integrations screen', () => {
		render(<TenantSettingsIntegrationsPage />);

		expect(screen.getByRole('heading', { name: 'Integrations' })).toBeTruthy();
		expect(screen.getByText('Connected')).toBeTruthy();
		expect(screen.getByText('Available integrations')).toBeTruthy();
		expect(screen.getByText('API access')).toBeTruthy();
	});

	test('ItShouldShowPublishingServicesBeforeTheEmptyLaterBlocks', () => {
		render(<TenantSettingsIntegrationsPage />);

		const order = [
			screen.getByTestId('aggregators-card-stub'),
			screen.getByText('Connected'),
			screen.getByText('Available integrations'),
			screen.getByText('API access'),
		];
		for (const [i, node] of order.slice(1).entries()) {
			expect(
				order[i]?.compareDocumentPosition(node) &
					Node.DOCUMENT_POSITION_FOLLOWING,
			).toBeTruthy();
		}
	});

	// The connected card is the real C3 surface now: its empty testid renders
	// through the C3 empty state; the other two cards keep their honest
	// coming-later states from the placeholder screen.
	test('shows an honest coming-later empty state per remaining card', () => {
		socialAccountsWire = [];
		render(<TenantSettingsIntegrationsPage />);

		expect(
			screen.getByTestId('tenant-settings-connected-integrations-empty'),
		).toBeTruthy();
		expect(
			screen.getByTestId('tenant-settings-available-integrations-empty'),
		).toBeTruthy();
		expect(screen.getByTestId('tenant-settings-api-access-empty')).toBeTruthy();
		expect(
			screen.getByText('Available integrations are coming later'),
		).toBeTruthy();
		expect(
			screen.getByText('API keys and webhooks are coming later'),
		).toBeTruthy();
	});

	test('renders no fake catalog entries or pretend-to-work connect controls', () => {
		render(<TenantSettingsIntegrationsPage />);

		expect(screen.queryByText(/Slack|Zapier|Notion/i)).toBeNull();
	});

	test('shows the reconnect banner once the query resolves with one account', async () => {
		socialAccountsWire = [
			{
				...needsReconnectAccount,
				id: '11111111-1111-1111-1111-111111111111',
				displayHandle: '@broken.bsky.social',
			},
		];
		mocks.needsReconnectAccounts = [
			{
				id: '11111111-1111-1111-1111-111111111111',
				displayHandle: '@broken.bsky.social',
				provider: 'bluesky',
				lastError: 'Bluesky refused: invalid app password',
			},
		];

		render(<TenantSettingsIntegrationsPage />);

		await waitFor(() => {
			const banners = screen.getAllByTestId('reconnect-banner');
			expect(banners.length).toBe(1);
			expect(banners[0].textContent).toContain('@broken.bsky.social');
			expect(banners[0].textContent).toContain('Bluesky refused');
		});
	});

	test('ItShouldNotShowTheReconnectBannerForAProviderTheOperatorDisabled', () => {
		mocks.disabledProviders = ['bluesky'];
		mocks.needsReconnectAccounts = [
			{
				id: '11111111-1111-1111-1111-111111111111',
				displayHandle: '@broken.bsky.social',
				provider: 'bluesky',
				lastError: null,
			},
		];

		render(<TenantSettingsIntegrationsPage />);

		expect(screen.queryByTestId('reconnect-banner')).toBeNull();
	});

	test('ItShouldOfferConnectMastodonAndListAMastodonAccountAsMastodon', async () => {
		socialAccountsWire = [
			{
				...activeAccount,
				id: 'm1',
				provider: 'mastodon',
				displayHandle: 'me@social.example',
			},
		];
		render(<TenantSettingsIntegrationsPage />);

		expect(screen.getAllByText('Mastodon')).toHaveLength(2); // column + line under the name
		await userEvent.setup().click(screen.getByText('Connect Mastodon'));
		expect(screen.getByTestId('mastodon-drawer-stub').textContent).toBe(
			'mastodon:connect',
		);
	});

	test('ItShouldHideTheConnectButtonOfEveryProviderTheOperatorDisabled', () => {
		mocks.disabledProviders = ['mastodon', 'discord_webhook'];
		render(<TenantSettingsIntegrationsPage />);

		expect(screen.queryByText('Connect Mastodon')).toBeNull();
		expect(screen.queryByText('Connect Discord')).toBeNull();
		expect(screen.getByText('Connect Pixelfed')).toBeTruthy();
		expect(screen.getByText('Connect Bluesky')).toBeTruthy();
	});

	test('ItShouldNotOfferReconnectOnARowOfADisabledProvider', async () => {
		mocks.disabledProviders = ['bluesky'];
		socialAccountsWire = [{ ...activeAccount, id: 'b1', provider: 'bluesky' }];
		render(<TenantSettingsIntegrationsPage />);

		fireEvent.click(screen.getByTestId('social-account-actions-b1'));
		await screen.findByRole('menuitem', { name: /disconnect/i });

		expect(screen.queryByRole('menuitem', { name: /reconnect/i })).toBeNull();
	});

	test('ItShouldLabelAggregatedPlatformsWithTheirAggregatorAndNeverOpenTheBlueskyDrawer', async () => {
		mocks.aggregatorsWire = [
			{
				kind: 'zernio',
				displayName: 'Zernio',
				keyHelpUrl: '',
				supportedPlatforms: ['facebook', 'instagram'],
				connection: { status: 'active', keyHint: 'a1b2' },
			},
		];
		socialAccountsWire = [
			{
				...activeAccount,
				id: 'f1',
				provider: 'facebook',
				displayHandle: 'Acme page',
				deliveryRoute: 'aggregator',
				aggregatorKind: 'zernio',
			},
			{
				...activeAccount,
				id: 'i1',
				provider: 'instagram',
				displayHandle: 'acme.insta',
				deliveryRoute: 'aggregator',
				aggregatorKind: 'zernio',
			},
		];
		render(<TenantSettingsIntegrationsPage />);

		const table = screen.getByTestId('tenant-settings-social-accounts-table');
		expect(within(table).getAllByText('Facebook')).toHaveLength(2); // column + line under the name
		expect(within(table).getAllByText('Instagram')).toHaveLength(2);
		// Zernio badge: column + the line under the name, twice per row.
		expect(within(table).getAllByText('via Zernio')).toHaveLength(4);

		fireEvent.click(screen.getByTestId('social-account-actions-f1'));
		await screen.findByRole('menuitem', { name: /disconnect/i });
		// A working imported account offers neither a re-sync nor a native reconnect.
		expect(screen.queryByRole('menuitem', { name: /re-sync/i })).toBeNull();
		expect(screen.queryByRole('menuitem', { name: /^reconnect$/i })).toBeNull();
		expect(screen.queryByTestId('bluesky-reconnect-drawer')).toBeNull();
	});

	test('ItShouldOfferReSyncAndTheCauseForABrokenAggregatedAccountButNoReconnect', async () => {
		mocks.aggregatorsWire = [
			{
				kind: 'zernio',
				displayName: 'Zernio',
				keyHelpUrl: '',
				supportedPlatforms: ['facebook'],
				connection: { status: 'active', keyHint: 'a1b2' },
			},
		];
		socialAccountsWire = [
			{
				...activeAccount,
				id: 'f9',
				provider: 'facebook',
				externalAccountId: 'zr-9',
				displayHandle: 'Acme page',
				status: 'needs_reconnect',
				lastError: 'Zernio says the page was disconnected',
				deliveryRoute: 'aggregator',
				aggregatorKind: 'zernio',
			},
		];
		render(<TenantSettingsIntegrationsPage />);

		// Once in the status column, once folded under the name (CSS hides it).
		expect(screen.getAllByTestId('failure-cause-f9')[0]?.textContent).toBe(
			'Zernio says the page was disconnected',
		);
		fireEvent.click(screen.getByTestId('social-account-actions-f9'));
		expect(screen.queryByRole('menuitem', { name: /^reconnect$/i })).toBeNull();
		fireEvent.click(await screen.findByRole('menuitem', { name: /re-sync/i }));

		expect(mocks.importAccounts).toHaveBeenCalledWith({
			tenantId: 't1',
			kind: 'zernio',
			accounts: [{ id: 'zr-9', label: 'Acme page' }],
			aggregatorName: 'Zernio',
		});
	});

	test('ItShouldShowProgressAndRefuseASecondRequestWhileAReSyncRuns', async () => {
		mocks.aggregatorsWire = [
			{
				kind: 'zernio',
				displayName: 'Zernio',
				keyHelpUrl: '',
				supportedPlatforms: ['facebook'],
				connection: { status: 'active', keyHint: 'a1b2' },
			},
		];
		socialAccountsWire = [
			{
				...activeAccount,
				id: 'f9',
				provider: 'facebook',
				externalAccountId: 'zr-9',
				displayHandle: 'Acme page',
				status: 'needs_reconnect',
				deliveryRoute: 'aggregator',
				aggregatorKind: 'zernio',
			},
		];
		mocks.resyncPending = true;
		render(<TenantSettingsIntegrationsPage />);

		fireEvent.click(screen.getByTestId('social-account-actions-f9'));
		const item = await screen.findByRole('menuitem', { name: /re-syncing/i });
		fireEvent.click(item);

		expect(item.getAttribute('aria-disabled')).toBe('true');
		expect(mocks.importAccounts).not.toHaveBeenCalled();
	});

	test('ItShouldReconnectANativeAccountFromTheBanner', () => {
		socialAccountsWire = [needsReconnectAccount];
		mocks.needsReconnectAccounts = [
			{
				id: needsReconnectAccount.id,
				displayHandle: needsReconnectAccount.displayHandle,
				provider: 'bluesky',
				lastError: null,
			},
		];
		render(<TenantSettingsIntegrationsPage />);

		fireEvent.click(screen.getByTestId('reconnect-banner-action'));

		expect(screen.getByTestId('bluesky-reconnect-drawer')).toBeTruthy();
	});

	test('ItShouldLeaveAnAggregatedAccountOutOfTheReconnectBanner', () => {
		mocks.aggregatorsWire = [
			{
				kind: 'zernio',
				displayName: 'Zernio',
				keyHelpUrl: '',
				supportedPlatforms: ['mastodon'],
				connection: { status: 'active', keyHint: 'a1b2' },
			},
		];
		socialAccountsWire = [
			{
				...activeAccount,
				id: 'm2',
				provider: 'mastodon',
				displayHandle: 'me@social.example',
				status: 'needs_reconnect',
				deliveryRoute: 'aggregator',
				aggregatorKind: 'zernio',
			},
		];
		mocks.needsReconnectAccounts = [
			{
				id: 'm2',
				displayHandle: 'me@social.example',
				provider: 'mastodon',
				lastError: 'Zernio says the account is disconnected',
			},
		];
		render(<TenantSettingsIntegrationsPage />);

		expect(screen.queryByTestId('reconnect-banner-action')).toBeNull();
		expect(screen.queryByTestId('mastodon-drawer-stub')).toBeNull();
	});

	test('ItShouldNotShowTheViaBadgeOnANativeAccountThatKeepsItsAggregatorLink', async () => {
		mocks.aggregatorsWire = [
			{
				kind: 'zernio',
				displayName: 'Zernio',
				keyHelpUrl: '',
				supportedPlatforms: ['facebook'],
				connection: { status: 'active', keyHint: 'a1b2' },
			},
		];
		socialAccountsWire = [
			{
				...activeAccount,
				id: 'f2',
				provider: 'facebook',
				displayHandle: 'Acme page',
				deliveryRoute: 'native',
				aggregatorKind: 'zernio',
			},
		];
		render(<TenantSettingsIntegrationsPage />);

		expect(screen.queryByText('via Zernio')).toBeNull();
		fireEvent.click(screen.getByTestId('social-account-actions-f2'));
		expect(
			await screen.findByRole('menuitem', { name: /^reconnect$/i }),
		).toBeTruthy();
		expect(
			screen.queryByRole('menuitem', { name: /re-sync from zernio/i }),
		).toBeNull();
	});

	test('ItShouldNotInventAnAggregatorNameWhileTheListLoadsOrFails', async () => {
		mocks.aggregatorsWire = [
			{
				kind: 'zernio',
				displayName: 'Zernio',
				keyHelpUrl: '',
				supportedPlatforms: ['facebook'],
				connection: { status: 'active', keyHint: 'a1b2' },
			},
		];
		socialAccountsWire = [
			{
				...activeAccount,
				id: 'f1',
				provider: 'facebook',
				displayHandle: 'Acme page',
				deliveryRoute: 'aggregator',
				aggregatorKind: 'zernio',
			},
		];

		for (const state of ['pending', 'error'] as const) {
			mocks.aggregatorsPending = state === 'pending';
			mocks.aggregatorsError = state === 'error';
			render(<TenantSettingsIntegrationsPage />);

			expect(screen.queryByText(/via /)).toBeNull();
			fireEvent.click(screen.getByTestId('social-account-actions-f1'));
			await screen.findByRole('menuitem', { name: /disconnect/i });
			expect(screen.queryByRole('menuitem', { name: /re-sync/i })).toBeNull();

			cleanup();
		}
	});

	test('ItShouldOfferEveryConnectButtonWhenNoProviderIsDisabled', () => {
		render(<TenantSettingsIntegrationsPage />);

		for (const label of [
			'Connect Mastodon',
			'Connect Pixelfed',
			'Connect Discord',
			'Connect Bluesky',
		]) {
			expect(screen.getByText(label)).toBeTruthy();
		}
	});

	test('ItShouldOpenTheSharedFediverseDrawerForPixelfedAndLabelItsRows', async () => {
		socialAccountsWire = [
			{
				...activeAccount,
				id: 'p9',
				provider: 'pixelfed',
				displayHandle: 'me@pix.example',
			},
		];
		render(<TenantSettingsIntegrationsPage />);

		expect(screen.getAllByText('Pixelfed')).toHaveLength(2); // column + line under the name
		await userEvent.setup().click(screen.getByText('Connect Pixelfed'));
		expect(screen.getByTestId('mastodon-drawer-stub').textContent).toBe(
			'pixelfed:connect',
		);
	});

	test('ItShouldOpenTheDiscordDrawerAndLabelAWebhookRow', async () => {
		socialAccountsWire = [
			{
				...activeAccount,
				id: 'd1',
				provider: 'discord_webhook',
				displayHandle: 'Release notes',
			},
		];
		render(<TenantSettingsIntegrationsPage />);

		expect(screen.getAllByText('Discord')).toHaveLength(2); // column + line under the name
		await userEvent.setup().click(screen.getByText('Connect Discord'));
		expect(screen.getByTestId('discord-drawer-stub').textContent).toBe(
			'connect',
		);
	});

	test('ItShouldReconnectEachNetworkInItsOwnDrawer', async () => {
		const user = userEvent.setup();
		socialAccountsWire = [
			{
				...activeAccount,
				id: 'p1',
				provider: 'pixelfed',
				displayHandle: 'pix',
			},
			{
				...activeAccount,
				id: 'd1',
				provider: 'discord_webhook',
				displayHandle: 'hook',
			},
		];
		render(<TenantSettingsIntegrationsPage />);

		await user.click(screen.getByTestId('social-account-actions-p1'));
		await user.click(await screen.findByText('Reconnect'));
		expect(screen.getByTestId('mastodon-drawer-stub').textContent).toBe(
			'pixelfed:pix',
		);
		expect(screen.queryByTestId('bluesky-reconnect-drawer')).toBeNull();
		cleanup();

		render(<TenantSettingsIntegrationsPage />);
		await user.click(screen.getByTestId('social-account-actions-d1'));
		await user.click(await screen.findByText('Reconnect'));
		expect(screen.getByTestId('discord-drawer-stub').textContent).toBe('hook');
		expect(screen.queryByTestId('bluesky-reconnect-drawer')).toBeNull();
	});

	test('ItShouldShowTheDefaultVisibilityOfFediverseAccountsOnly', () => {
		socialAccountsWire = [
			{
				...activeAccount,
				id: 'm1',
				provider: 'mastodon',
				displayHandle: 'me@social.example',
				defaultVisibility: 'private',
			},
			activeAccount,
		];
		render(<TenantSettingsIntegrationsPage />);

		const table = screen.getByTestId('tenant-settings-social-accounts-table');
		expect(within(table).getByText('Followers only')).toBeTruthy();
		expect(within(table).queryByText('Public')).toBeNull();
	});

	test('ItShouldOfferTheVisibilityActionOnFediverseRowsOnlyAndOpenItsDrawer', async () => {
		const user = userEvent.setup();
		socialAccountsWire = [
			{
				...activeAccount,
				id: 'm1',
				provider: 'mastodon',
				displayHandle: 'me@social.example',
			},
			activeAccount,
		];
		render(<TenantSettingsIntegrationsPage />);

		await user.click(screen.getByTestId('social-account-actions-a1'));
		expect(await screen.findByText('Reconnect')).toBeTruthy();
		expect(screen.queryByText('Default visibility')).toBeNull();
		await user.keyboard('{Escape}');
		cleanup();

		render(<TenantSettingsIntegrationsPage />);
		await user.click(screen.getByTestId('social-account-actions-m1'));
		await user.click(await screen.findByText('Default visibility'));
		expect(screen.getByTestId('visibility-drawer-stub').textContent).toBe(
			'me@social.example',
		);
	});

	test('ItShouldAskWhatToDoWhenAReconnectCameBackAsAnotherAccount', () => {
		mocks.mismatch = {
			expectedHandle: 'a@x.example',
			actualHandle: 'b@x.example',
			provider: 'mastodon',
			instance: 'x.example',
		};
		render(<TenantSettingsIntegrationsPage />);

		expect(screen.getByTestId('mismatch-dialog-stub').textContent).toBe(
			'b@x.example != a@x.example',
		);
		mocks.mismatch = null;
	});

	test('ItShouldExplainWhenTheUserDeniedTheMastodonAuthorization', () => {
		mocks.mastodonDenied = true;
		render(<TenantSettingsIntegrationsPage />);

		expect(
			screen.getByTestId('mastodon-authorization-denied').textContent,
		).toBe('Mastodon authorization was cancelled.');
		mocks.mastodonDenied = false;
	});
});
