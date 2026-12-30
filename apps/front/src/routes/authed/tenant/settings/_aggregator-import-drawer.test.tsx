/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { AddPeopleFlow } from '~/components/add-panel/use-add-people-flow';
import type { AggregatorRow } from '~/lib/query/aggregators';

// jsdom has no `scrollTo` on elements; the panel brings its list back to the top on a new search.
if (!('scrollTo' in Element.prototype)) {
	Object.defineProperty(Element.prototype, 'scrollTo', {
		value: () => undefined,
		configurable: true,
	});
}

type Listed = {
	aggregatorAccountId: string;
	provider: string;
	handle: string;
	supported: boolean;
	alreadyImported: boolean;
};

const mocks = vi.hoisted(() => ({
	accounts: vi.fn<() => Promise<{ accounts: Listed[] }>>(),
	importAccounts:
		vi.fn<
			(input: {
				tenantId: string;
				kind: string;
				accounts: { id: string; label: string }[];
				aggregatorName: string;
			}) => Promise<unknown[]>
		>(),
	toastSuccess: vi.fn<(message: string) => void>(),
	isLoggedOut: vi.fn<(error: unknown) => boolean>(() => false),
}));

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, unknown>) =>
			options ? `${key}:${Object.values(options).join(',')}` : key,
	}),
}));

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	toastLocalMutationResult: {
		success: mocks.toastSuccess,
		error: vi.fn<(message: string) => void>(),
	},
	displayLocalMutationFailure: vi.fn<() => Promise<void>>(),
}));

vi.mock('@org/shared-ts/lib/should-logout-for-failure', () => ({
	shouldLogoutForFailure: mocks.isLoggedOut,
}));

vi.mock('~/lib/query/aggregators', async (importOriginal) => ({
	...(await importOriginal<typeof import('~/lib/query/aggregators')>()),
	aggregatorsApi: {
		accounts: {
			getFetchOptions: (variables: { kind: string }) => ({
				queryKey: ['test-accounts', variables],
				queryFn: () => mocks.accounts(),
			}),
		},
	},
	useImportAggregatorAccountsMutation: () => ({
		mutateAsync: mocks.importAccounts,
	}),
}));

import { AggregatorImportDrawer } from './_aggregator-import-drawer';

const ROW: AggregatorRow = {
	kind: 'partner',
	displayName: 'Partner',
	keyHelpUrl: 'https://example.com/help',
	supportedPlatforms: ['facebook'],
	connection: null,
};

const listed = (id: string, handle: string, extra: Partial<Listed> = {}) => ({
	aggregatorAccountId: id,
	provider: 'facebook',
	handle,
	supported: true,
	alreadyImported: false,
	...extra,
});

const setOpen = vi.fn<(isOpen: boolean) => void>();
const onSessionExpired = vi.fn<() => void>();
const noop = () => undefined;
const chosen = { value: 0 };
const flow = (): AddPeopleFlow => ({
	canAssign: true,
	choices: chosen.value,
	isOpen: true,
	setOpen,
	setChoices: noop,
	dialogs: {
		isDiscardOpen: false,
		onDiscardOpenChange: noop,
		onDiscard: noop,
		isNavigationBlocked: false,
		onLeavePage: noop,
		onStayOnPage: noop,
	},
});

const renderDrawer = () =>
	render(
		<QueryClientProvider
			client={
				new QueryClient({ defaultOptions: { queries: { retry: false } } })
			}
		>
			<AggregatorImportDrawer
				aggregator={ROW}
				tenantId="t1"
				flow={flow()}
				onSessionExpired={onSessionExpired}
			/>
		</QueryClientProvider>,
	);

const row = (name: string, present = false) =>
	`import-accounts-row${present ? '-present' : ''}:${name},settings:provider-facebook,Partner`;
const confirmWith = async (count: number) => {
	fireEvent.click(
		await screen.findByRole('button', { name: `import-accounts-add:${count}` }),
	);
	const dialog = await screen.findByRole('alertdialog');
	fireEvent.click(
		within(dialog).getByRole('button', {
			name: `import-accounts-add:${count}`,
		}),
	);
};

beforeEach(() => {
	mocks.accounts.mockResolvedValue({
		accounts: [
			listed('a1', 'Acme page'),
			listed('a2', 'Beta page'),
			listed('a3', 'Gamma page', { alreadyImported: true }),
			listed('a4', 'Delta page', { supported: false }),
		],
	});
	mocks.importAccounts.mockResolvedValue([]);
});

afterEach(() => {
	cleanup();
	chosen.value = 0;
	vi.clearAllMocks();
});

describe('import accounts panel', () => {
	test('lists the supported accounts, the imported one greyed, the unsupported one not at all', async () => {
		renderDrawer();

		expect(
			await screen.findByRole('button', { name: row('Acme page') }),
		).toBeTruthy();
		const imported = screen.getByRole('button', {
			name: row('Gamma page', true),
		});
		expect(
			imported.hasAttribute('disabled') || imported.ariaDisabled === 'true',
		).toBe(true);
		expect(screen.queryByText('Delta page')).toBeNull();
		expect(screen.getByText('import-accounts-all:3')).toBeTruthy();
	});

	test('says so when the aggregator lists nothing', async () => {
		mocks.accounts.mockResolvedValue({ accounts: [] });
		renderDrawer();

		expect(
			await screen.findByText('import-accounts-empty:Partner'),
		).toBeTruthy();
	});

	test('more than 100: the first 100 of the total, the hint to search', async () => {
		mocks.accounts.mockResolvedValue({
			accounts: Array.from({ length: 130 }, (_, index) =>
				listed(`a${index}`, `Page ${index}`),
			),
		});
		renderDrawer();

		expect(
			await screen.findByText('import-accounts-caption:100,130'),
		).toBeTruthy();
		expect(screen.getByText('import-accounts-more:30')).toBeTruthy();
	});

	test('searches the list already fetched, without a second call', async () => {
		renderDrawer();
		await screen.findByRole('button', { name: row('Acme page') });

		fireEvent.change(screen.getByLabelText('import-accounts-search-label'), {
			target: { value: 'BÉTA' },
		});

		expect(await screen.findByText('import-accounts-found:1')).toBeTruthy();
		expect(screen.queryByRole('button', { name: row('Acme page') })).toBeNull();
		expect(mocks.accounts).toHaveBeenCalledTimes(1);
	});

	test('two accounts with the same name stay two rows', async () => {
		mocks.accounts.mockResolvedValue({
			accounts: [listed('a1', 'Acme'), listed('a2', 'Acme')],
		});
		renderDrawer();

		expect(
			await screen.findAllByRole('button', { name: row('Acme') }),
		).toHaveLength(2);
	});

	test('imports all the chosen accounts in ONE call, after the confirmation that names the billing', async () => {
		chosen.value = 2;
		renderDrawer();
		fireEvent.click(
			await screen.findByRole('button', { name: row('Beta page') }),
		);
		fireEvent.click(screen.getByRole('button', { name: row('Acme page') }));
		expect(mocks.importAccounts).not.toHaveBeenCalled();

		await confirmWith(2);

		await waitFor(() =>
			expect(mocks.importAccounts).toHaveBeenCalledWith({
				tenantId: 't1',
				kind: 'partner',
				accounts: [
					{ id: 'a2', label: 'Beta page' },
					{ id: 'a1', label: 'Acme page' },
				],
				aggregatorName: 'Partner',
			}),
		);
		expect(mocks.importAccounts).toHaveBeenCalledTimes(1);
		// The import already says its outcome: the panel adds no second toast.
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
		await waitFor(() => expect(setOpen).toHaveBeenCalledWith(false));
	});

	test('a refused import saves nothing: the panel says so and keeps the choices', async () => {
		mocks.importAccounts.mockRejectedValue(new Error('refused'));
		renderDrawer();
		fireEvent.click(
			await screen.findByRole('button', { name: row('Acme page') }),
		);

		await confirmWith(1);

		expect(await screen.findByText('add-people-save-failed-none')).toBeTruthy();
		expect(setOpen).not.toHaveBeenCalledWith(false);
	});

	test('sends the person back to the sign-in when the session is lost', async () => {
		mocks.importAccounts.mockRejectedValue(new Error('401'));
		mocks.isLoggedOut.mockReturnValue(true);
		renderDrawer();
		fireEvent.click(
			await screen.findByRole('button', { name: row('Acme page') }),
		);

		await confirmWith(1);

		await waitFor(() => expect(onSessionExpired).toHaveBeenCalledTimes(1));
	});
});
