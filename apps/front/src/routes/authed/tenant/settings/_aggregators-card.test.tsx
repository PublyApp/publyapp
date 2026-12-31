/**
 * @vitest-environment jsdom
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { AggregatorRow } from '~/lib/query/aggregators';

const mocks = vi.hoisted(() => ({
	data: { aggregators: [] as unknown[] },
	error: null as Error | null,
}));

vi.mock('~/lib/query/aggregators', async (importOriginal) => ({
	...(await importOriginal<object>()),
	useAggregatorsQuery: () => ({
		data: mocks.error ? undefined : mocks.data,
		isPending: false,
		isLoading: false,
		isFetching: false,
		isError: mocks.error !== null,
		error: mocks.error,
		refetch: vi.fn<() => Promise<void>>(),
	}),
	useTestAggregatorKeyMutation: () => ({
		mutate: vi.fn<(input: { tenantId: string; kind: string }) => void>(),
		isPending: false,
	}),
}));

vi.mock('./_remove-aggregator-key-dialog', () => ({
	RemoveAggregatorKeyDialog: ({
		aggregator,
	}: {
		aggregator: { displayName: string } | null;
	}) =>
		aggregator ? (
			<div data-testid="remove-dialog">{aggregator.displayName}</div>
		) : null,
}));

vi.mock('./_aggregator-key-drawer', () => ({
	AggregatorKeyDrawer: () => null,
}));

vi.mock('./_aggregator-import-drawer', () => ({
	AggregatorImportDrawer: ({
		aggregator,
	}: {
		aggregator: { displayName: string } | null;
	}) =>
		aggregator ? (
			<div data-testid="import-drawer">{aggregator.displayName}</div>
		) : null,
}));

vi.mock('./_aggregator-accounts-drawer', () => ({
	AggregatorAccountsDrawer: ({
		aggregator,
	}: {
		aggregator: { displayName: string } | null;
	}) =>
		aggregator ? (
			<div data-testid="accounts-drawer">{aggregator.displayName}</div>
		) : null,
}));

// The flow reads the router's history, which this card test has no need of.
vi.mock('~/components/add-panel/use-add-people-flow', () => ({
	useAddPeopleFlow: () => ({}),
}));

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, string>) =>
			options?.['hint'] ? `${key}:${options['hint']}` : key,
		i18n: { resolvedLanguage: 'en', language: 'en' },
	}),
}));

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { AggregatorsCard } from './_aggregators-card';

/** The page keeps the open service in the address: a plain state stands in for it. */
const CardHarness = (props: { tenantId: string; canManage: boolean }) => {
	const [importKind, setImportKind] = useState<string | null>(null);

	return (
		<AggregatorsCard
			{...props}
			importKind={importKind}
			onImportChange={setImportKind}
		/>
	);
};

const WIRE = {
	kind: 'partner',
	displayName: 'Partner',
	keyHelpUrl: 'https://example.com/help',
	supportedPlatforms: ['facebook'],
	connection: null,
} satisfies Partial<AggregatorRow>;

afterEach(() => {
	cleanup();
	mocks.error = null;
});

describe('aggregators card', () => {
	test('ItShouldOfferToConnectWhenNoKeyIsSaved', () => {
		mocks.data = { aggregators: [WIRE] };

		render(<CardHarness tenantId="t1" canManage />);

		expect(screen.getByText('aggregator-not-connected')).toBeTruthy();
		expect(screen.getByText('aggregator-connect')).toBeTruthy();
		expect(screen.queryByText('aggregator-remove-key')).toBeNull();
	});

	test('ItShouldShowOnlyTheKeyHintAndTheActionsWhenConnected', () => {
		mocks.data = {
			aggregators: [
				{
					...WIRE,
					connection: {
						status: 'active',
						keyHint: 'a1b2',
						lastCheckedAt: null,
						lastError: null,
					},
				},
			],
		};

		render(<CardHarness tenantId="t1" canManage />);

		expect(screen.getByText('aggregator-key-hint:a1b2')).toBeTruthy();
		expect(screen.getByText('aggregator-test-key')).toBeTruthy();
		expect(screen.getByText('aggregator-remove-key')).toBeTruthy();
	});

	test.each([
		[true, null, false, false],
		[false, 'not_allowed', true, true],
		[false, null, true, false],
		[false, 'something_new', true, false],
	])(
		'ItShouldSayWhenTheAggregatorDoesNotReportResults %s %s',
		(reportsResults, webhookFailure, notice, cause) => {
			mocks.data = {
				aggregators: [
					{
						...WIRE,
						connection: {
							status: 'active',
							keyHint: 'a1b2',
							reportsResults,
							webhookFailure,
						},
					},
				],
			};

			render(<CardHarness tenantId="t1" canManage />);

			expect(screen.queryByText(/aggregator-reports-off/) !== null).toBe(
				notice,
			);
			expect(
				screen.queryByText(/aggregator-reports-not-allowed/) !== null,
			).toBe(cause);
			expect(screen.queryByText(/aggregator-reports-not-set-up/) !== null).toBe(
				notice && !cause,
			);
		},
	);

	test('ItShouldOfferTheImportListingOnlyOnceAKeyWorks', () => {
		mocks.data = { aggregators: [WIRE] };
		render(<CardHarness tenantId="t1" canManage />);
		expect(screen.queryByText('aggregator-import-title')).toBeNull();
		cleanup();

		mocks.data = {
			aggregators: [
				{
					...WIRE,
					connection: {
						status: 'active',
						keyHint: 'a1b2',
						lastCheckedAt: null,
						lastError: null,
					},
				},
			],
		};
		render(<CardHarness tenantId="t1" canManage />);

		expect(screen.queryByTestId('import-drawer')).toBeNull();
		fireEvent.click(screen.getByText('aggregator-import-title'));
		expect(screen.getByTestId('import-drawer').textContent).toBe('Partner');
	});

	test.each([
		['a service that is not ready (no key)', 'partner', null, false],
		['a service that does not exist', 'foo', 'active', false],
		['a service that is ready', 'partner', 'active', true],
	])(
		'ItShouldOpenTheAccountsFromTheAddressOnlyForAReadyService (%s)',
		(_, importKind, status, opens) => {
			mocks.data = {
				aggregators: [
					{
						...WIRE,
						connection: status
							? {
									status,
									keyHint: 'a1b2',
									lastCheckedAt: null,
									lastError: null,
								}
							: null,
					},
				],
			};

			render(
				<AggregatorsCard
					tenantId="t1"
					canManage
					importKind={importKind}
					onImportChange={() => undefined}
				/>,
			);

			expect(screen.queryByTestId('import-drawer') !== null).toBe(opens);
		},
	);

	test('ItShouldKeepViewAccountsForAReadOnlyMember', () => {
		mocks.data = {
			aggregators: [
				{
					...WIRE,
					connection: {
						status: 'active',
						keyHint: 'a1b2',
						lastCheckedAt: null,
						lastError: null,
					},
				},
			],
		};

		render(<CardHarness tenantId="t1" canManage={false} />);

		expect(screen.queryByText('aggregator-import-title')).toBeNull();
		expect(screen.queryByText('aggregator-connect')).toBeNull();
		fireEvent.click(screen.getByText('aggregator-view-accounts'));

		expect(screen.getByTestId('accounts-drawer').textContent).toBe('Partner');
		expect(screen.queryByTestId('import-drawer')).toBeNull();
	});

	test('ItShouldHideEveryActionWithoutThePermission', () => {
		mocks.data = { aggregators: [WIRE] };

		render(<CardHarness tenantId="t1" canManage={false} />);

		expect(screen.queryByText('aggregator-connect')).toBeNull();
	});

	test('ItShouldAskForConfirmationInsteadOfRemovingTheKeyOnClick', () => {
		mocks.data = {
			aggregators: [
				{
					...WIRE,
					connection: {
						status: 'active',
						keyHint: 'a1b2',
						lastCheckedAt: null,
						lastError: null,
					},
				},
			],
		};

		render(<CardHarness tenantId="t1" canManage />);
		expect(screen.queryByTestId('remove-dialog')).toBeNull();
		fireEvent.click(screen.getByText('aggregator-remove-key'));

		expect(screen.getByTestId('remove-dialog').textContent).toBe('Partner');
	});

	test('ItShouldRenderNothingForAMemberRefusedTheList', () => {
		mocks.error = Object.assign(new Error('forbidden'), { status: 403 });

		const { container } = render(
			<CardHarness tenantId="t1" canManage={false} />,
		);

		expect(container.innerHTML).toBe('');
	});
});
