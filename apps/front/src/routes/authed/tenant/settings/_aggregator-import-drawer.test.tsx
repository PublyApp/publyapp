/**
 * @vitest-environment jsdom
 */
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { AggregatorRow } from '~/lib/query/aggregators';

const mocks = vi.hoisted(() => ({
	accounts: [] as unknown[],
	state: 'data' as 'data' | 'pending' | 'error',
	error: null as Error | { status: number; translationKey: string } | null,
	refetch: vi.fn<() => void>(),
	mutate:
		vi.fn<
			(
				input: { tenantId: string; kind: string; accountIds: string[] },
				options?: { onSuccess?: () => void },
			) => void
		>(),
}));

vi.mock('~/lib/query/aggregators', async (importOriginal) => ({
	...(await importOriginal<object>()),
	useImportAggregatorAccountsMutation: () => ({
		mutate: mocks.mutate,
		isPending: false,
	}),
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
	'common:aggregator-accounts-unreachable': '{{name}} could not be reached.',
	'aggregator-key-refused': 'This key was refused.',
	'provider-unreachable': 'Nothing was stored.',
	'common:try-again': 'Try again',
	'common:an-error-occurred': 'Something went wrong',
	'aggregator-import-title': 'Import accounts',
	'aggregator-import-submit': 'Import ({{count}})',
	'aggregator-import-select': 'Select {{handle}}',
	'aggregator-import-description': 'Accounts {{name}} lists.',
	'aggregator-import-empty': '{{name}} lists no accounts.',
	'aggregator-import-unsupported': 'Not supported for publishing yet.',
	'aggregator-import-already-imported': 'Already imported',
	'aggregator-import-billing-note':
		'{{name}} bills accounts beyond the free 2 on your own plan.',
	'settings:provider-facebook': 'Facebook',
	'social-accounts:reason-aggregator-needs-reconnection':
		'Reconnect this page in the aggregator.',
	'social-accounts:reason-aggregator-cannot-post':
		'Posting is not enabled for this page.',
} satisfies Record<string, string>;

const translate = (key: string, options?: Record<string, unknown>): string => {
	const template = EN_LABELS[key as keyof typeof EN_LABELS] ?? key;
	if (!options) {
		return template;
	}

	return template.replace(/\{\{(\w+)\}\}/g, (_match, name: string) =>
		typeof options[name] === 'string' || typeof options[name] === 'number'
			? String(options[name])
			: `{{${name}}}`,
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

const FACEBOOK_PAGE = {
	aggregatorAccountId: 'a1',
	provider: 'facebook',
	handle: 'Acme page',
	supported: true,
	alreadyImported: false,
};

const renderDrawer = (canImport = true) =>
	render(
		<AggregatorImportDrawer
			aggregator={ROW}
			tenantId="t1"
			canImport={canImport}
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
	mocks.mutate.mockClear();
});

describe('aggregator import drawer', () => {
	test('ItShouldNameOnlyThePassedAggregatorAndShowTheBillingNote', () => {
		mocks.accounts = [];

		renderDrawer(false);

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
		expect(screen.queryByText(/not available yet/i)).toBeNull();
	});

	test.each([
		['needs_reconnection', 'Reconnect this page in the aggregator.'],
		['cannot_post', 'Posting is not enabled for this page.'],
	])(
		'ItShouldWarnBeforeTheTickWhenThePageIsNotUsable (%s)',
		(health, sentence) => {
			mocks.accounts = [{ ...FACEBOOK_PAGE, health }];

			renderDrawer();

			expect(
				screen.getByTestId('aggregator-account-health-a1').textContent,
			).toBe(sentence);
			const box = screen.getByTestId('aggregator-account-select-a1');
			expect(box.getAttribute('aria-disabled')).not.toBe('true');
		},
	);

	test.each([['usable'], [undefined], ['a_value_from_the_future']])(
		'ItShouldWarnAboutNothingForAUsableOrUnknownHealth (%s)',
		(health) => {
			mocks.accounts = [{ ...FACEBOOK_PAGE, health }];

			renderDrawer();

			expect(screen.queryByTestId('aggregator-account-health-a1')).toBeNull();
		},
	);

	test('ItShouldShowTheEmptyStateWhenTheAggregatorListsNoAccount', () => {
		renderDrawer();

		expect(screen.getByTestId('aggregator-import-empty')).toBeTruthy();
	});

	test('ItShouldOfferNoImportActionToAReadOnlyMember', () => {
		mocks.accounts = [FACEBOOK_PAGE];

		renderDrawer(false);

		expect(screen.queryByRole('button', { name: /import/i })).toBeNull();
		expect(screen.queryByRole('checkbox')).toBeNull();
	});

	test('ItShouldTitleTheDrawerImportAccountsForWhoMayImport', () => {
		renderDrawer();

		expect(screen.getByText('Import accounts')).toBeTruthy();
	});

	test('ItShouldKeepTheImportButtonDisabledUntilAnAccountIsTicked', () => {
		mocks.accounts = [FACEBOOK_PAGE];

		renderDrawer();

		const button = screen.getByRole('button', { name: 'Import (0)' });
		expect((button as HTMLButtonElement).disabled).toBe(true);
		fireEvent.click(screen.getByLabelText('Select Acme page'));
		expect(
			(screen.getByRole('button', { name: 'Import (1)' }) as HTMLButtonElement)
				.disabled,
		).toBe(false);
	});

	test('ItShouldNotLetAnUnsupportedOrImportedRowBeTicked', () => {
		mocks.accounts = [
			{ ...FACEBOOK_PAGE, aggregatorAccountId: 'a2', supported: false },
			{ ...FACEBOOK_PAGE, aggregatorAccountId: 'a3', alreadyImported: true },
		];

		renderDrawer();

		for (const id of ['a2', 'a3']) {
			const box = screen.getByTestId(`aggregator-account-select-${id}`);
			expect(
				box.hasAttribute('disabled') || box.getAttribute('aria-disabled'),
			).toBeTruthy();
		}
		expect(
			(screen.getByRole('button', { name: 'Import (0)' }) as HTMLButtonElement)
				.disabled,
		).toBe(true);
	});

	test('ItShouldImportOnlyTheTickedAccountsAndClearTheSelectionOnSuccess', () => {
		mocks.accounts = [
			FACEBOOK_PAGE,
			{ ...FACEBOOK_PAGE, aggregatorAccountId: 'a4', handle: 'Other page' },
		];

		renderDrawer();
		fireEvent.click(screen.getByLabelText('Select Other page'));
		fireEvent.click(screen.getByRole('button', { name: 'Import (1)' }));

		expect(mocks.mutate).toHaveBeenCalledTimes(1);
		const [input, options] = mocks.mutate.mock.calls[0] ?? [];
		expect(input).toEqual({
			tenantId: 't1',
			kind: 'partner',
			accounts: [{ id: 'a4', label: 'Other page' }],
			aggregatorName: 'Partner',
		});
		act(() => options?.onSuccess?.());
		expect(screen.getByRole('button', { name: 'Import (0)' })).toBeTruthy();
	});

	test('ItShouldNotCountATickedAccountThatLeftTheListAfterAReload', () => {
		mocks.accounts = [FACEBOOK_PAGE];
		const view = renderDrawer();
		fireEvent.click(screen.getByLabelText('Select Acme page'));
		expect(screen.getByRole('button', { name: 'Import (1)' })).toBeTruthy();

		mocks.accounts = [];
		view.rerender(
			<AggregatorImportDrawer
				aggregator={ROW}
				tenantId="t1"
				canImport
				onOpenChange={vi.fn<(open: boolean) => void>()}
			/>,
		);

		const button = screen.getByRole('button', { name: 'Import (0)' });
		expect((button as HTMLButtonElement).disabled).toBe(true);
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
