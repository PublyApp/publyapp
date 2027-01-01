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

import {
	getFailureMessage,
	toApiFailure,
} from '@org/shared-ts/lib/api-failure/to-api-failure';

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
	health?: string;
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

vi.mock('~/lib/i18n/use-response-message-translator', () => ({
	useResponseMessageTranslator: () => (key: string) => key,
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

let client = new QueryClient();
const renderDrawer = () => {
	client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

	return render(
		<QueryClientProvider client={client}>
			<AggregatorImportDrawer
				aggregator={ROW}
				tenantId="t1"
				flow={flow()}
				onSessionExpired={onSessionExpired}
			/>
		</QueryClientProvider>,
	);
};

const NETWORK = 'settings:provider-facebook';
const row = (name: string, present = false, more = '') =>
	`import-accounts-row${present ? '-present' : ''}:${name},${NETWORK}${more},Partner`;
// Offline gives the shared sentence of every screen (not the panel's « the search failed »).
const OFFLINE = getFailureMessage(
	toApiFailure(new TypeError('Failed to fetch')),
	{
		translate: (key: string) => key,
	},
);
const IMPORTED = ' · settings:aggregator-state-imported';
const UNSUPPORTED = ' · settings:aggregator-state-unsupported';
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
	test('lists every account: the imported and the unsupported ones greyed with their reason, never hidden', async () => {
		renderDrawer();

		expect(
			await screen.findByRole('button', { name: row('Acme page') }),
		).toBeTruthy();
		for (const name of [
			row('Gamma page', true, IMPORTED),
			row('Delta page', false, UNSUPPORTED),
		]) {
			const greyed = screen.getByRole('button', { name });
			expect(
				greyed.hasAttribute('disabled') || greyed.ariaDisabled === 'true',
			).toBe(true);
		}
		expect(screen.getByText('import-accounts-all:4')).toBeTruthy();
	});

	test.each([
		[
			'one chosen account has a problem: the sentence is about one',
			[0],
			'import-accounts-confirm-warning:1',
		],
		[
			'two are chosen, one has a problem: the sentence is about several',
			[0, 1],
			'import-accounts-confirm-warning:2',
		],
		[
			'only an account that is not chosen has a problem: no sentence',
			[1],
			null,
		],
	])(
		'the confirmation says what to be careful about when %s',
		async (_, chosenIndexes, sentence) => {
			mocks.accounts.mockResolvedValue({
				accounts: [
					listed('a1', 'Acme page', { health: 'needs_reconnection' }),
					listed('a2', 'Beta page'),
				],
			});
			renderDrawer();
			const names = [
				row('Acme page', false, ' · settings:aggregator-state-reconnect'),
				row('Beta page'),
			];
			for (const index of chosenIndexes) {
				fireEvent.click(
					await screen.findByRole('button', { name: names[index] }),
				);
			}
			fireEvent.click(
				await screen.findByRole('button', {
					name: `import-accounts-add:${chosenIndexes.length}`,
				}),
			);

			const dialog = await screen.findByRole('alertdialog');
			expect(
				dialog.textContent?.includes('import-accounts-confirm-warning'),
			).toBe(sentence !== null);
			if (sentence) {
				expect(dialog.textContent).toContain(sentence);
			}
		},
	);

	test('choose all skips the greyed accounts and the count follows', async () => {
		renderDrawer();
		await screen.findByRole('button', { name: row('Acme page') });

		fireEvent.click(
			screen.getByRole('button', { name: 'add-people-choose-all' }),
		);

		expect(
			await screen.findByRole('button', { name: 'import-accounts-add:2' }),
		).toBeTruthy();
	});

	test('says the billing before anything is chosen', async () => {
		renderDrawer();

		expect(
			await screen.findByText(
				'common:import-accounts-confirm-description:Partner',
			),
		).toBeTruthy();
	});

	test.each([
		['needs_reconnection', 'settings:aggregator-state-reconnect'],
		['cannot_post', 'settings:aggregator-state-cannot-post'],
	])(
		'says the health problem %s in a few words after the network',
		async (health, key) => {
			mocks.accounts.mockResolvedValue({
				accounts: [listed('a1', 'Acme page', { health })],
			});
			renderDrawer();

			expect(
				await screen.findByRole('button', {
					name: row('Acme page', false, ` · ${key}`),
				}),
			).toBeTruthy();
		},
	);

	test.each([
		[
			{ status: 503, translationKey: 'provider-unreachable' },
			'common:aggregator-accounts-unreachable:Partner',
		],
		[
			{ status: 400, translationKey: 'aggregator-key-refused' },
			'aggregator-key-refused',
		],
		[{ status: 429, translationKey: 'too-many-requests' }, 'too-many-requests'],
		// Offline: the same shared sentence as every other screen, not « the search failed ».
		[new TypeError('Failed to fetch'), OFFLINE],
	])(
		'every failure of the list says its cause, with the retry (%j)',
		async (error, text) => {
			mocks.accounts.mockRejectedValueOnce(error);
			renderDrawer();

			expect(await screen.findByText(text)).toBeTruthy();
			expect(screen.queryByText('add-people-failed')).toBeNull();
			fireEvent.click(screen.getByRole('button', { name: 'retry' }));
			expect(
				await screen.findByRole('button', { name: row('Acme page') }),
			).toBeTruthy();
		},
	);

	test('a key removed meanwhile says so and offers no retry that can never work', async () => {
		mocks.accounts.mockRejectedValueOnce({
			status: 404,
			translationKey: 'aggregator-connection-not-found',
		});
		renderDrawer();

		expect(
			await screen.findByText('aggregator-connection-not-found'),
		).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'retry' })).toBeNull();
	});

	test('a reload that fails keeps the list already on screen', async () => {
		renderDrawer();
		await screen.findByRole('button', { name: row('Acme page') });

		// The list was kept for a minute and is now stale; the service answers « too many requests ».
		await client.invalidateQueries();
		mocks.accounts.mockRejectedValue({
			status: 429,
			translationKey: 'too-many-requests',
		});
		fireEvent.change(screen.getByRole('textbox'), {
			target: { value: 'page' },
		});

		await waitFor(() =>
			expect(mocks.accounts.mock.calls.length).toBeGreaterThan(1),
		);
		expect(
			await screen.findByRole('button', { name: row('Beta page') }),
		).toBeTruthy();
		expect(screen.queryByText('too-many-requests')).toBeNull();
	});

	test('shows a loading state while the accounts load', async () => {
		mocks.accounts.mockImplementation(() => new Promise(() => undefined));
		renderDrawer();

		expect(await screen.findByText('import-accounts-loading')).toBeTruthy();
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

		// Nothing else tells them apart: the end of the id does, so the chips differ too.
		expect(
			await screen.findByRole('button', { name: row('Acme (…a1)') }),
		).toBeTruthy();
		expect(
			screen.getByRole('button', { name: row('Acme (…a2)') }),
		).toBeTruthy();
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

	test('an account that left the service: the others go in, it is refused on its own row, and the list is read again', async () => {
		const gone = Object.assign(new Error('not importable'), {
			status: 422,
			translationKey: 'aggregator-account-not-importable',
			errors: {
				aggregatorAccountIds: [
					"'a2' is not in this organisation's list, or cannot be imported yet.",
				],
			},
		});
		mocks.importAccounts.mockRejectedValueOnce(gone).mockResolvedValue([]);
		renderDrawer();
		fireEvent.click(
			await screen.findByRole('button', { name: row('Acme page') }),
		);
		fireEvent.click(screen.getByRole('button', { name: row('Beta page') }));

		await confirmWith(2);

		// The first call named both, the second sent only the one that is still listed.
		await waitFor(() => expect(mocks.importAccounts).toHaveBeenCalledTimes(2));
		expect(mocks.importAccounts.mock.calls[1][0].accounts).toEqual([
			{ id: 'a1', label: 'Acme page' },
		]);
		expect(
			await screen.findByText('refused-masculine · refused-left-service:0'),
		).toBeTruthy();
		expect(screen.getByText('import-accounts-partly-refused:1,1')).toBeTruthy();
	});

	test('a second account leaves while the others are sent again: each one is refused on its own row', async () => {
		const leaves = (id: string) =>
			Object.assign(new Error('not importable'), {
				status: 422,
				translationKey: 'aggregator-account-not-importable',
				errors: {
					aggregatorAccountIds: [
						`'${id}' is not in this organisation's list, or cannot be imported yet.`,
					],
				},
			});
		mocks.accounts.mockResolvedValue({
			accounts: [
				listed('a1', 'Acme page'),
				listed('a2', 'Beta page'),
				listed('a3', 'Gamma page'),
			],
		});
		mocks.importAccounts
			.mockRejectedValueOnce(leaves('a2'))
			.mockRejectedValueOnce(leaves('a3'))
			.mockResolvedValue([]);
		renderDrawer();
		for (const name of ['Acme page', 'Beta page', 'Gamma page']) {
			fireEvent.click(await screen.findByRole('button', { name: row(name) }));
		}

		await confirmWith(3);

		await waitFor(() => expect(mocks.importAccounts).toHaveBeenCalledTimes(3));
		expect(
			mocks.importAccounts.mock.calls.map(([call]) =>
				call.accounts.map(({ id }) => id),
			),
		).toEqual([['a1', 'a2', 'a3'], ['a1', 'a3'], ['a1']]);
		expect(
			await screen.findAllByText('refused-masculine · refused-left-service:0'),
		).toHaveLength(2);
		expect(screen.getByText('import-accounts-partly-refused:1,2')).toBeTruthy();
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
