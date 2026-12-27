/**
 * @vitest-environment jsdom
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { TenantsForPickerData } from '~/lib/query/tenants-for-picker';

import {
	TenantStatusObject,
	type TenantStatus,
} from '@org/client-ts/models/index';

const mocks = vi.hoisted(() => ({
	data: undefined as TenantsForPickerData | undefined,
	navigate: vi.fn<(options: Record<string, unknown>) => void>(),
	refetch: vi.fn<() => void>(),
}));

vi.mock('@tanstack/react-router', () => ({
	useNavigate: () => mocks.navigate,
}));
vi.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('~/lib/query/tenants-for-picker', async (importOriginal) => ({
	...(await importOriginal<typeof import('~/lib/query/tenants-for-picker')>()),
	useTenantsForPickerQuery: () => ({
		data: mocks.data,
		isPending: false,
		isLoading: false,
		isFetching: false,
		isError: false,
		error: null,
		refetch: mocks.refetch,
	}),
}));

import { OrganisationSwitcher } from './_organisation-switcher';

const row = (n: number, status: TenantStatus = TenantStatusObject.Active) => ({
	id: `t-${n}`,
	name: `Org ${n}`,
	code: `org-${n}`,
	status,
});
const setTenants = (rows: ReturnType<typeof row>[]) => {
	mocks.data = {
		tenants: rows,
		activeCount: rows.length,
		totalCount: rows.length,
		hasDeletedTenants: false,
		hasSuspendedTenants: false,
	};
};
const open = () =>
	fireEvent.click(screen.getAllByTestId('organisation-switcher-trigger')[0]);

afterEach(() => {
	cleanup();
	mocks.navigate.mockReset();
});

describe('OrganisationSwitcher', () => {
	test('a single organisation shows its name, not a button', () => {
		setTenants([row(1)]);
		render(<OrganisationSwitcher tenant={row(1)} />);

		expect(screen.getByTestId('tenant-workspace-tenant-name').textContent).toBe(
			'Org 1',
		);
		expect(screen.queryByTestId('organisation-switcher-trigger')).toBeNull();
	});

	test('lists the organisations with a check on the current one and goes to the one chosen', () => {
		setTenants([row(1), row(2)]);
		render(<OrganisationSwitcher tenant={row(1)} />);
		open();

		const options = screen.getAllByRole('menuitemradio');
		expect(options).toHaveLength(2);
		expect(options[0].getAttribute('aria-checked')).toBe('true');
		expect(screen.queryByTestId('organisation-switcher-search')).toBeNull();

		fireEvent.click(options[1]);
		expect(mocks.navigate).toHaveBeenCalledWith(
			expect.objectContaining({
				to: '/tenant/account',
				state: {
					organisationSwitch: expect.objectContaining({ tenantId: 't-2' }),
				},
			}),
		);
	});

	test('choosing the current one only closes the menu', () => {
		setTenants([row(1), row(2)]);
		render(<OrganisationSwitcher tenant={row(1)} />);
		open();
		fireEvent.click(screen.getAllByRole('menuitemradio')[0]);

		expect(mocks.navigate).not.toHaveBeenCalled();
	});

	test('a suspended organisation is shown but cannot be chosen', () => {
		setTenants([row(1), row(2, TenantStatusObject.Suspended)]);
		render(<OrganisationSwitcher tenant={row(1)} />);
		open();

		const suspended = screen.getAllByRole('menuitemradio')[1];
		expect(suspended.getAttribute('aria-disabled')).toBe('true');
		fireEvent.click(suspended);
		expect(mocks.navigate).not.toHaveBeenCalled();
	});

	test('more than seven organisations add a search that narrows the list', () => {
		setTenants([1, 2, 3, 4, 5, 6, 7, 8].map((n) => row(n)));
		render(<OrganisationSwitcher tenant={row(1)} />);
		open();

		fireEvent.change(screen.getByRole('searchbox'), {
			target: { value: 'org 8' },
		});
		expect(screen.getAllByRole('menuitemradio')).toHaveLength(1);

		fireEvent.change(screen.getByRole('searchbox'), {
			target: { value: 'zzz' },
		});
		expect(screen.queryAllByRole('menuitemradio')).toHaveLength(0);
		expect(screen.getByTestId('organisation-switcher-empty')).toBeTruthy();
	});

	test('the search ignores accents and case', () => {
		const rows = [1, 2, 3, 4, 5, 6, 7].map((n) => row(n));
		setTenants([...rows, { ...row(8), name: 'Éléphant' }]);
		render(<OrganisationSwitcher tenant={row(1)} />);
		open();

		fireEvent.change(screen.getByRole('searchbox'), {
			target: { value: 'elephant' },
		});
		expect(screen.getAllByRole('menuitemradio')).toHaveLength(1);
	});

	test('a pointer sliding over the rows leaves the focus in the search field', async () => {
		setTenants([1, 2, 3, 4, 5, 6, 7, 8].map((n) => row(n)));
		render(<OrganisationSwitcher tenant={row(1)} />);
		open();
		const field = screen.getByRole('searchbox');
		field.focus();
		const rows = screen.getAllByRole('menuitemradio');

		// The menu moves the focus to the row under the pointer.
		for (const option of rows.slice(1, 4)) {
			fireEvent.pointerMove(option);
			option.focus();
		}
		await Promise.resolve();

		expect(document.activeElement).toBe(field);
	});

	test('a letter typed stays in the field when the row under a resting pointer leaves', async () => {
		setTenants([1, 2, 3, 4, 5, 6, 7, 8].map((n) => row(n)));
		render(<OrganisationSwitcher tenant={row(1)} />);
		open();
		const field = screen.getByRole('searchbox');
		field.focus();
		fireEvent.keyDown(field, { key: 'o' });
		const [first] = screen.getAllByRole('menuitemradio');

		// The menu hands the focus to itself when the pointer leaves a row.
		fireEvent.pointerLeave(first);
		await Promise.resolve();

		expect(document.activeElement).toBe(field);
	});

	describe('Enter in the search', () => {
		const eight = () => {
			setTenants(
				[1, 2, 3, 4, 5, 6, 7, 8].map((n) =>
					row(
						n,
						n === 1 ? TenantStatusObject.Suspended : TenantStatusObject.Active,
					),
				),
			);
			render(<OrganisationSwitcher tenant={row(8)} />);
			open();
			fireEvent.change(screen.getByRole('searchbox'), {
				target: { value: 'org' },
			});
		};

		test('opens the first organisation that can be chosen', () => {
			eight();
			fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Enter' });

			expect(mocks.navigate).toHaveBeenCalledWith(
				expect.objectContaining({
					state: {
						organisationSwitch: expect.objectContaining({ tenantId: 't-2' }),
					},
				}),
			);
		});

		test('does nothing when no organisation matches', () => {
			eight();
			fireEvent.change(screen.getByRole('searchbox'), {
				target: { value: 'zzz' },
			});
			fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Enter' });

			expect(mocks.navigate).not.toHaveBeenCalled();
		});

		test('does nothing while the search is empty, or on a repeat', () => {
			eight();
			fireEvent.keyDown(screen.getByRole('searchbox'), {
				key: 'Enter',
				repeat: true,
			});
			fireEvent.change(screen.getByRole('searchbox'), {
				target: { value: '' },
			});
			fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Enter' });

			expect(mocks.navigate).not.toHaveBeenCalled();
		});

		test('does nothing on the clear button', () => {
			eight();
			fireEvent.keyDown(screen.getByRole('button', { name: 'clear-search' }), {
				key: 'Enter',
			});

			expect(mocks.navigate).not.toHaveBeenCalled();
		});

		test('does nothing while a composition ends', () => {
			eight();
			fireEvent.compositionEnd(screen.getByRole('searchbox'));
			fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Enter' });
			fireEvent.keyDown(screen.getByRole('searchbox'), {
				key: 'Enter',
				isComposing: true,
			});

			expect(mocks.navigate).not.toHaveBeenCalled();
		});
	});

	test('opening the list reads it again', () => {
		setTenants([row(1), row(2)]);
		render(<OrganisationSwitcher tenant={row(1)} />);
		mocks.refetch.mockClear();
		open();

		expect(mocks.refetch).toHaveBeenCalled();
	});

	test('an organisation that is not active says why in its row', () => {
		setTenants([row(1), row(2, TenantStatusObject.Pending)]);
		render(<OrganisationSwitcher tenant={row(1)} />);
		open();

		expect(screen.getAllByRole('menuitemradio')[1].textContent).toContain(
			'status-pending',
		);
	});
});
