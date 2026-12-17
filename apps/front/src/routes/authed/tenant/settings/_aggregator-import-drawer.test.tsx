/**
 * @vitest-environment jsdom
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { AggregatorRow } from '~/lib/query/aggregators';

const mocks = vi.hoisted(() => ({
	accounts: [] as unknown[],
	state: 'data' as 'data' | 'pending' | 'error',
	error: null as Error | { status: number; translationKey: string } | null,
	refetch: vi.fn<() => void>(),
}));

vi.mock('~/lib/query/aggregators', async (importOriginal) => ({
	...(await importOriginal<object>()),
	useAggregatorAccountsQuery: () => ({
		data: mocks.state === 'data' ? { accounts: mocks.accounts } : undefined,
		isPending: mocks.state === 'pending',
		isLoading: mocks.state === 'pending',
		isFetching: mocks.state === 'pending',
		isError: mocks.state === 'error',
		error: mocks.state === 'error' ? mocks.error : null,
		refetch: mocks.refetch,
	}),
}));

const EN_LABELS = {
	'aggregator-accounts-title': '{{name}} accounts',
	'aggregator-accounts-unreachable': '{{name}} could not be reached.',
	'aggregator-key-refused': 'This key was refused.',
	'provider-unreachable': 'Nothing was stored.',
	'common:try-again': 'Try again',
	'common:an-error-occurred': 'Something went wrong',
	'aggregator-import-description': 'Accounts {{name}} lists.',
	'aggregator-import-empty': '{{name}} lists no accounts.',
	'aggregator-import-unsupported': 'Not supported for publishing yet.',
	'aggregator-import-supported':
		'Supported for publishing. Import is not available yet.',
	'aggregator-import-already-imported': 'Already imported',
	'aggregator-import-billing-note':
		'{{name}} bills accounts beyond the free 2 on your own plan.',
	'settings:provider-facebook': 'Facebook',
} satisfies Record<string, string>;

const translate = (key: string, options?: Record<string, unknown>): string => {
	const template = EN_LABELS[key as keyof typeof EN_LABELS] ?? key;
	if (!options) {
		return template;
	}

	return template.replace(/\{\{(\w+)\}\}/g, (_match, name: string) =>
		typeof options[name] === 'string' ? options[name] : `{{${name}}}`,
	);
};

vi.mock('~/components/error-views/error-kind-state', () => ({
	ErrorKindState: () => <div role="alert" data-testid="shared-error-state" />,
}));

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: translate,
		i18n: { resolvedLanguage: 'fr', language: 'fr' },
	}),
}));

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { AggregatorImportDrawer } from './_aggregator-import-drawer';

const ROW: AggregatorRow = {
	kind: 'partner',
	displayName: 'Partner',
	keyHelpUrl: 'https://example.com/help',
	supportedPlatforms: ['facebook'],
	connection: null,
};

const renderDrawer = () =>
	render(
		<AggregatorImportDrawer
			aggregator={ROW}
			tenantId="t1"
			onOpenChange={vi.fn<(open: boolean) => void>()}
		/>,
	);

afterEach(() => {
	cleanup();
	mocks.accounts = [];
	mocks.state = 'data';
	mocks.error = null;
});

beforeEach(() => {
	mocks.refetch.mockClear();
});

describe('aggregator import drawer', () => {
	test('ItShouldNameOnlyThePassedAggregatorAndShowTheBillingNote', () => {
		mocks.accounts = [];

		renderDrawer();

		expect(screen.getByText('Partner accounts')).toBeTruthy();
		expect(screen.getByText('Accounts Partner lists.')).toBeTruthy();
		expect(
			screen.getByText(
				EN_LABELS['aggregator-import-billing-note'].replace(
					'{{name}}',
					'Partner',
				),
			),
		).toBeTruthy();
	});

	test('ItShouldListSupportedAccountsWithTheirPlatform', () => {
		mocks.accounts = [
			{
				aggregatorAccountId: 'a1',
				provider: 'facebook',
				handle: 'Acme page',
				supported: true,
				alreadyImported: false,
			},
		];

		renderDrawer();

		expect(screen.getByText('Acme page')).toBeTruthy();
		expect(screen.getByText('Facebook')).toBeTruthy();
		expect(
			screen.getByText(EN_LABELS['aggregator-import-supported']),
		).toBeTruthy();
		expect(
			screen.queryByText(EN_LABELS['aggregator-import-unsupported'] ?? ''),
		).toBeNull();
		expect(
			screen.getByTestId('aggregator-account-a1').getAttribute('aria-disabled'),
		).toBeNull();
	});

	test('ItShouldDisableAnUnsupportedAccountAndShowTheReason', () => {
		mocks.accounts = [
			{
				aggregatorAccountId: 'a2',
				provider: 'tiktok',
				handle: '@acme',
				supported: false,
				alreadyImported: false,
			},
		];

		renderDrawer();

		expect(
			screen.getByTestId('aggregator-account-a2').getAttribute('aria-disabled'),
		).toBe('true');
		expect(
			screen.getByText(EN_LABELS['aggregator-import-unsupported'] ?? ''),
		).toBeTruthy();
	});

	test('ItShouldMarkAnAlreadyImportedAccount', () => {
		mocks.accounts = [
			{
				aggregatorAccountId: 'a3',
				provider: 'facebook',
				handle: 'Acme page',
				supported: true,
				alreadyImported: true,
			},
		];

		renderDrawer();

		expect(screen.getByText('Already imported')).toBeTruthy();
		// An imported page is not told « import not available yet ».
		expect(
			screen.queryByText(EN_LABELS['aggregator-import-supported']),
		).toBeNull();
	});

	test('ItShouldShowTheEmptyStateWhenTheAggregatorListsNoAccount', () => {
		renderDrawer();

		expect(screen.getByTestId('aggregator-import-empty')).toBeTruthy();
	});

	test('ItShouldOfferNoImportActionInSliceTwo', () => {
		mocks.accounts = [
			{
				aggregatorAccountId: 'a1',
				provider: 'facebook',
				handle: 'Acme page',
				supported: true,
				alreadyImported: false,
			},
		];

		renderDrawer();

		expect(screen.queryByRole('button', { name: /import/i })).toBeNull();
		expect(screen.queryByRole('checkbox')).toBeNull();
	});

	test('ItShouldShowALoadingStateWhileTheAccountsLoad', () => {
		mocks.state = 'pending';

		renderDrawer();

		expect(screen.queryByTestId('aggregator-import-empty')).toBeNull();
		expect(screen.queryByTestId('aggregator-import-error')).toBeNull();
	});

	test('ItShouldSayTheKeyWasRefusedWhenTheAggregatorRefusesIt', () => {
		mocks.state = 'error';
		mocks.error = { status: 400, translationKey: 'aggregator-key-refused' };

		renderDrawer();

		expect(screen.getByText('This key was refused.')).toBeTruthy();
	});

	test('ItShouldNameTheAggregatorWhenItCannotBeReachedAndRetry', () => {
		mocks.state = 'error';
		mocks.error = { status: 503, translationKey: 'provider-unreachable' };

		renderDrawer();

		expect(screen.getByText('Partner could not be reached.')).toBeTruthy();
		expect(screen.queryByText('Nothing was stored.')).toBeNull();
		fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
		expect(mocks.refetch).toHaveBeenCalledTimes(1);
	});

	test('ItShouldKeepTheSharedOfflineStateWhenTheNetworkIsCut', () => {
		mocks.state = 'error';
		mocks.error = new TypeError('Failed to fetch');

		renderDrawer();

		expect(screen.queryByTestId('aggregator-import-error')).toBeNull();
		expect(screen.queryByText('Failed to fetch')).toBeNull();
		expect(screen.getByTestId('shared-error-state')).toBeTruthy();
	});
});
