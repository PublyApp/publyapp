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

import type {
	FindTenantsAsStaffResponse,
	TenantUserCompanyBulkActionResult,
} from '@org/client-ts/models/index';

// jsdom has no `scrollTo` on elements; the panel brings its list back to the top on a new search.
if (!('scrollTo' in Element.prototype)) {
	Object.defineProperty(Element.prototype, 'scrollTo', {
		value: () => undefined,
		configurable: true,
	});
}

const mocks = vi.hoisted(() => ({
	picker:
		vi.fn<
			(variables: {
				q?: string;
				size?: number;
				linkedUserId?: string;
			}) => Promise<FindTenantsAsStaffResponse>
		>(),
	link: vi.fn<
		(variables: {
			userId: string;
			tenantIds: string[];
		}) => Promise<TenantUserCompanyBulkActionResult>
	>(),
	invalidate: vi.fn<() => Promise<void>>(() => Promise.resolve()),
	toastSuccess: vi.fn<(message: string) => void>(),
	toastError: vi.fn<(message: string) => void>(),
	failure: vi.fn<(error: unknown, fallback: string) => Promise<void>>(),
	isLoggedOut: vi.fn<(error: unknown) => boolean>(() => false),
}));

vi.mock('~/lib/i18n/use-response-message-translator', () => ({
	useResponseMessageTranslator: () => (key: string) => key,
}));

vi.mock('react-i18next', () => {
	const t = (key: string, options?: Record<string, unknown>) =>
		options ? `${key}:${Object.values(options).join(',')}` : key;
	return { useTranslation: () => ({ t, i18n: { t } }) };
});

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	toastLocalMutationResult: {
		success: mocks.toastSuccess,
		error: mocks.toastError,
	},
	displayLocalMutationFailure: mocks.failure,
}));

vi.mock('@org/shared-ts/lib/should-logout-for-failure', () => ({
	shouldLogoutForFailure: mocks.isLoggedOut,
}));

vi.mock('~/lib/query/staff-tenants', () => ({
	invalidateAllStaffTenantScopes: mocks.invalidate,
}));

vi.mock('~/lib/query/staff-global-tenant-users', async (importOriginal) => {
	const actual =
		await importOriginal<
			typeof import('~/lib/query/staff-global-tenant-users')
		>();
	return {
		...actual,
		invalidateGlobalTenantUsers: mocks.invalidate,
		staffGlobalTenantUsersApi: {
			tenantPicker: {
				getFetchOptions: (variables: { q?: string }) => ({
					queryKey: ['test-picker', variables],
					queryFn: () => mocks.picker(variables),
				}),
			},
		},
		useLinkGlobalTenantUserCompaniesMutation: () => ({
			mutateAsync: mocks.link,
		}),
	};
});

import { LinkOrganizationsDrawer } from './_link-organizations-drawer';

const USER_ID = 'user-1';
const row = (name: string, present = false, code = '') =>
	`link-organizations-row${present ? '-present' : ''}:${name},${code}`;
const organization = (
	id: string,
	name: string,
	isLinkedToUser = false,
	code = '',
) => ({
	id,
	name,
	code,
	logoUrl: null,
	status: null,
	isLinkedToUser,
});
const setOpen = vi.fn<(isOpen: boolean) => void>();
const onSessionExpired = vi.fn<() => void>();
const noop = () => undefined;
const flow: AddPeopleFlow = {
	canAssign: true,
	choices: 0,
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
};

const chosen = { value: 0 };
const renderDrawer = (isOpen = true) =>
	render(
		<QueryClientProvider
			client={
				new QueryClient({ defaultOptions: { queries: { retry: false } } })
			}
		>
			<LinkOrganizationsDrawer
				userId={USER_ID}
				flow={{ ...flow, isOpen, choices: chosen.value }}
				onSessionExpired={onSessionExpired}
			/>
		</QueryClientProvider>,
	);

const confirmWith = async (count: number) => {
	fireEvent.click(
		await screen.findByRole('button', {
			name: `link-organizations-add:${count}`,
		}),
	);
	const dialog = await screen.findByRole('alertdialog');
	fireEvent.click(
		within(dialog).getByRole('button', {
			name: `link-organizations-add:${count}`,
		}),
	);
};

beforeEach(() => {
	mocks.picker.mockResolvedValue({
		data: [
			organization('t1', 'Acme'),
			organization('t2', 'Globex'),
			organization('t3', 'Initech', true),
		],
		totalCount: 3,
	});
	mocks.link.mockResolvedValue({ succeededCount: 1, failedCount: 0 });
});

afterEach(() => {
	cleanup();
	chosen.value = 0;
	vi.clearAllMocks();
});

describe('link organizations panel', () => {
	test('asks the server nothing while closed', () => {
		renderDrawer(false);
		expect(mocks.picker).not.toHaveBeenCalled();
	});

	test('lists the organizations of this person, the linked one greyed', async () => {
		renderDrawer();

		expect(
			await screen.findByRole('button', { name: row('Acme') }),
		).toBeTruthy();
		expect(mocks.picker).toHaveBeenCalledWith(
			expect.objectContaining({ size: 100, linkedUserId: USER_ID }),
		);
		const linked = screen.getByRole('button', {
			name: row('Initech', true),
		});
		expect(
			linked.hasAttribute('disabled') || linked.ariaDisabled === 'true',
		).toBe(true);
		expect(screen.getByText('link-organizations-all:3')).toBeTruthy();
	});

	test('says so when there is no organization at all', async () => {
		mocks.picker.mockResolvedValue({ data: [], totalCount: 0 });
		renderDrawer();

		expect(await screen.findByText('link-organizations-empty:')).toBeTruthy();
	});

	test('more than 100: the first 100, the total and the hint to search', async () => {
		mocks.picker.mockResolvedValue({
			data: Array.from({ length: 100 }, (_, index) =>
				organization(`t${index}`, `Org ${index}`),
			),
			totalCount: 250,
		});
		renderDrawer();

		expect(
			await screen.findByText('link-organizations-caption:100,250'),
		).toBeTruthy();
		expect(screen.getByText('link-organizations-more:150')).toBeTruthy();
	});

	test('two organizations with the same name stay two rows', async () => {
		mocks.picker.mockResolvedValue({
			data: [organization('t1', 'Acme'), organization('t2', 'Acme')],
			totalCount: 2,
		});
		renderDrawer();

		expect(
			await screen.findAllByRole('button', { name: row('Acme') }),
		).toHaveLength(2);
	});

	test('searches on the server once the typing has paused', async () => {
		renderDrawer();
		await screen.findByRole('button', { name: row('Acme') });

		fireEvent.change(screen.getByLabelText('link-organizations-search-label'), {
			target: { value: 'glo' },
		});

		await waitFor(() =>
			expect(mocks.picker.mock.calls.at(-1)?.[0]).toMatchObject({ q: 'glo' }),
		);
	});

	test('links nothing at the click, then the chosen ones after the confirmation', async () => {
		chosen.value = 2;
		mocks.link.mockResolvedValue({ succeededCount: 2, failedCount: 0 });
		renderDrawer();
		fireEvent.click(await screen.findByRole('button', { name: row('Globex') }));
		fireEvent.click(screen.getByRole('button', { name: row('Acme') }));
		expect(mocks.link).not.toHaveBeenCalled();

		await confirmWith(2);

		await waitFor(() =>
			expect(mocks.link).toHaveBeenCalledWith({
				userId: USER_ID,
				tenantIds: ['t2', 't1'],
			}),
		);
		await waitFor(() =>
			expect(mocks.toastSuccess).toHaveBeenCalledWith(
				'tenant-user-company-assign-success:2',
			),
		);
		expect(mocks.invalidate).toHaveBeenCalled();
	});

	test.each([
		[
			{ translationKey: 'tenant-seat-limit-reached', limit: 5 },
			'refused · refused-seat-limit:5',
		],
		[
			{ translationKey: 'user-already-member-of-tenant' },
			'refused · refused-already-member:0',
		],
		[{ translationKey: 'tenant-not-found' }, 'refused · refused-not-found:0'],
		[
			{ translationKey: 'user-has-staff-account' },
			'refused · refused-staff-account:0',
		],
		// The server always gives the limit: without it, no false number.
		[{ translationKey: 'tenant-seat-limit-reached' }, 'refused'],
		// Never the raw key or the server's English: « Refusée » alone.
		[{ errorEscaped: 'Something else' }, 'refused'],
		[{ translationKey: 'a-new-key' }, 'refused'],
	])(
		'keeps the refused organization chosen with a short reason (%j)',
		async (item, short) => {
			chosen.value = 2;
			mocks.link.mockResolvedValue({
				succeededCount: 1,
				failedCount: 1,
				failedItems: [{ tenantId: 't2', tenantName: 'Globex', ...item }],
			});
			renderDrawer();
			fireEvent.click(await screen.findByRole('button', { name: row('Acme') }));
			fireEvent.click(screen.getByRole('button', { name: row('Globex') }));

			await confirmWith(2);

			expect(
				await screen.findByText('link-organizations-partly-refused:1,1'),
			).toBeTruthy();
			expect(await screen.findByText(short)).toBeTruthy();
			expect(mocks.toastSuccess).not.toHaveBeenCalled();
		},
	);

	test('sends the person back to the sign-in when the session is lost', async () => {
		mocks.link.mockRejectedValue(new Error('401'));
		mocks.isLoggedOut.mockReturnValue(true);
		renderDrawer();
		fireEvent.click(await screen.findByRole('button', { name: row('Acme') }));

		await confirmWith(1);

		await waitFor(() => expect(onSessionExpired).toHaveBeenCalledTimes(1));
	});

	test('two organisations of the same name show their codes, so they can be told apart', async () => {
		mocks.picker.mockResolvedValue({
			data: [
				organization('o1', 'Horizon', false, 'horizon-1'),
				organization('o2', 'Horizon', false, 'horizon-2'),
			],
			totalCount: 2,
		});
		renderDrawer();

		expect(
			await screen.findByRole('button', {
				name: row('Horizon', false, 'horizon-1'),
			}),
		).toBeTruthy();
		expect(
			screen.getByRole('button', { name: row('Horizon', false, 'horizon-2') }),
		).toBeTruthy();
	});

	test('a list refused with a 403 says the server sentence and offers no retry', async () => {
		mocks.picker.mockRejectedValue({
			status: 403,
			title: 'Forbidden',
			detail: 'denied',
		});
		renderDrawer();

		expect(await screen.findByText(/denied|Forbidden/)).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'retry' })).toBeNull();
	});

	test('a list that failed for another reason can be tried again', async () => {
		mocks.picker.mockRejectedValueOnce({ status: 503, title: 'Unavailable' });
		renderDrawer();

		fireEvent.click(await screen.findByRole('button', { name: 'retry' }));

		expect(
			(
				await screen.findAllByRole('button', {
					name: /^link-organizations-row:/,
				})
			).length,
		).toBeTruthy();
	});
});
