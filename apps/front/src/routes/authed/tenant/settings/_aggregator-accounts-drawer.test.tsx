/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { AggregatorRow } from '~/lib/query/aggregators';

type FakeQuery = {
	data: { accounts: Record<string, string | boolean>[] } | undefined;
	error: { status: number; translationKey: string } | null;
	isPending: boolean;
	isError: boolean;
	refetch: () => Promise<void>;
};

const mocks = vi.hoisted(() => {
	const query: FakeQuery = {
		data: undefined,
		error: null,
		isPending: false,
		isError: false,
		refetch: vi.fn<() => Promise<void>>(),
	};

	return { query };
});

vi.mock('~/lib/i18n/use-response-message-translator', () => ({
	useResponseMessageTranslator: () => (key: string) => key,
}));

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, unknown>) =>
			options ? `${key}:${Object.values(options).join(',')}` : key,
	}),
}));

vi.mock('~/lib/query/aggregators', async (importOriginal) => ({
	...(await importOriginal<typeof import('~/lib/query/aggregators')>()),
	useAggregatorAccountsQuery: () => mocks.query,
}));

import { AggregatorAccountsDrawer } from './_aggregator-accounts-drawer';

const ROW: AggregatorRow = {
	kind: 'partner',
	displayName: 'Partner',
	keyHelpUrl: 'https://example.com/help',
	supportedPlatforms: ['facebook'],
	connection: null,
};

const renderDrawer = () =>
	render(
		<AggregatorAccountsDrawer
			aggregator={ROW}
			tenantId="t1"
			onOpenChange={() => undefined}
		/>,
	);

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

describe('read-only accounts list', () => {
	test('lists the accounts with their network and reasons, without any choice', () => {
		mocks.query.data = {
			accounts: [
				{
					aggregatorAccountId: 'a1',
					provider: 'facebook',
					handle: 'Acme page',
					supported: false,
					alreadyImported: true,
					health: 'cannot_post',
				},
			],
		};
		renderDrawer();

		const detail = screen.getByTestId('aggregator-account-a1').textContent;
		expect(detail).toContain('Acme page');
		// One state, in a few words: already imported wins over the rest.
		expect(detail).toContain('settings:aggregator-state-imported');
		expect(detail).not.toContain('settings:aggregator-state-unsupported');
		expect(detail).not.toContain('settings:aggregator-state-cannot-post');
		expect(
			screen.queryByRole('button', { name: /import-accounts-add/ }),
		).toBeNull();
		expect(screen.queryByRole('checkbox')).toBeNull();
	});

	test('two accounts with the same name are told apart by the end of their id', () => {
		mocks.query.data = {
			accounts: [
				{
					aggregatorAccountId: 'acct-0001',
					provider: 'facebook',
					handle: 'Page Acme',
					supported: true,
					alreadyImported: false,
				},
				{
					aggregatorAccountId: 'acct-0002',
					provider: 'facebook',
					handle: 'Page Acme',
					supported: true,
					alreadyImported: false,
				},
			],
		};
		renderDrawer();

		expect(
			screen.getByTestId('aggregator-account-acct-0001').textContent,
		).toContain('Page Acme (…0001)');
		expect(
			screen.getByTestId('aggregator-account-acct-0002').textContent,
		).toContain('Page Acme (…0002)');
	});

	test('says the real cause of a failed list, with the retry', () => {
		mocks.query.data = undefined;
		mocks.query.isError = true;
		mocks.query.error = { status: 503, translationKey: 'provider-unreachable' };
		renderDrawer();

		expect(
			screen.getByText('common:aggregator-accounts-unreachable:Partner'),
		).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: 'common:try-again' }));
		expect(mocks.query.refetch).toHaveBeenCalledTimes(1);
	});
});
