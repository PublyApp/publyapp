/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { AggregatorRow } from '~/lib/query/aggregators';

const mocks = vi.hoisted(() => ({
	accounts: [] as unknown[],
}));

vi.mock('~/lib/query/aggregators', async (importOriginal) => ({
	...(await importOriginal<object>()),
	useAggregatorAccountsQuery: () => ({
		data: { accounts: mocks.accounts },
		isPending: false,
		isLoading: false,
		isFetching: false,
		isError: false,
		error: null,
		refetch: vi.fn(),
	}),
}));

const EN_LABELS = {
	'aggregator-import': 'Import from {{name}}',
	'aggregator-import-description': 'Accounts {{name}} lists.',
	'aggregator-import-empty': '{{name}} lists no accounts.',
	'aggregator-import-unsupported':
		'Not supported for publishing yet, so it cannot be imported.',
	'aggregator-import-already-imported': 'Already imported',
	'provider-facebook': 'Facebook',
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

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: translate,
		i18n: { resolvedLanguage: 'en', language: 'en' },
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
			onOpenChange={vi.fn()}
		/>,
	);

afterEach(() => {
	cleanup();
	mocks.accounts = [];
});

describe('aggregator import drawer', () => {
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
});
