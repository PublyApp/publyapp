/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

type GlobalTenantUsersModule =
	typeof import('~/lib/query/staff-global-tenant-users');

/** The members of a query result the drawer reads. */
type PickerQueryStub = {
	data: unknown;
	isPending: boolean;
	isLoading: boolean;
	isFetching: boolean;
	isError: boolean;
	error: unknown;
	refetch: () => void;
};

const mocks = vi.hoisted(() => ({
	useGlobalTenantUsersPickerQuery:
		vi.fn<
			(
				...args: Parameters<
					GlobalTenantUsersModule['useGlobalTenantUsersPickerQuery']
				>
			) => PickerQueryStub
		>(),
	linkMutateAsync:
		vi.fn<
			ReturnType<
				GlobalTenantUsersModule['useLinkGlobalTenantUserCompaniesMutation']
			>['mutateAsync']
		>(),
}));

vi.mock('~/lib/query/staff-global-tenant-users', async (importOriginal) => {
	const actual =
		await importOriginal<
			typeof import('~/lib/query/staff-global-tenant-users')
		>();
	return {
		...actual,
		useGlobalTenantUsersPickerQuery: mocks.useGlobalTenantUsersPickerQuery,
		useLinkGlobalTenantUserCompaniesMutation: () => ({
			mutateAsync: mocks.linkMutateAsync,
			isPending: false,
		}),
	};
});

import { LinkCompaniesDrawerHost } from './$userId-organizations-drawer';

const pickerOf = (rows: unknown[]) => ({
	data: { data: rows, nextCursor: null },
	isPending: false,
	isLoading: false,
	isFetching: false,
	isError: false,
	error: null,
	refetch: vi.fn<() => void>(),
});

// A failed *refetch* keeps the last good data (TanStack v5 flips
// `status: 'error'` without clearing `data`); the drawer must keep showing
// the company rows instead of collapsing to the error paragraph alone.
const staleErrorPicker = (rows: unknown[]) => ({
	...pickerOf(rows),
	isError: true,
	error: { status: 503, title: 'Service Unavailable', detail: 'x' },
});

const renderHost = () =>
	render(
		createElement(
			QueryClientProvider,
			{ client: new QueryClient() },
			createElement(LinkCompaniesDrawerHost, {
				userId: 'user-1',
				isOpen: true,
				onOpenChange: vi.fn<(isOpen: boolean) => void>(),
			}),
		),
	);

beforeEach(() => {
	mocks.useGlobalTenantUsersPickerQuery.mockReset();
});

afterEach(() => {
	cleanup();
});

describe('LinkCompaniesDrawerHost companies picker', () => {
	test('keeps the loaded company rows when a background refetch fails', () => {
		mocks.useGlobalTenantUsersPickerQuery.mockReturnValue(
			staleErrorPicker([{ id: 't1', name: 'Acme', logoUrl: null }]),
		);

		renderHost();

		expect(screen.getByTestId('link-companies-options')).toBeTruthy();
		expect(screen.getByText('Acme')).toBeTruthy();
	});

	test('shows the no-items message when the query resolves with zero companies', () => {
		mocks.useGlobalTenantUsersPickerQuery.mockReturnValue(pickerOf([]));

		renderHost();

		expect(screen.getByText('no-organizations-found')).toBeTruthy();
		expect(screen.getByTestId('link-companies-options')).toBeTruthy();
		// Pins the organisation wording of the search field (identity `t`).
		expect(screen.getByPlaceholderText('search-tenants')).toBeTruthy();
	});

	// F-M1 (#2341): in the held-data + refetch-error state the rows must
	// reconcile IN PLACE. Passing an inline arrow as ErrorSlot made QueryDisplay
	// mount a fresh component type on every host render, so ticking a row (which
	// re-renders the host through setSelectedTenantIds) destroyed and rebuilt
	// the whole subtree — the just-focused checkbox lost the DOM node and focus.
	test('keeps the same focused row node when a tick re-renders a held-data refetch error', () => {
		mocks.useGlobalTenantUsersPickerQuery.mockReturnValue(
			staleErrorPicker([{ id: 't1', name: 'Acme', logoUrl: null }]),
		);
		renderHost();

		const checkbox = screen.getByRole('checkbox', { name: 'Acme' });
		checkbox.focus();
		expect(document.activeElement).toBe(checkbox);

		// Ticking the row re-renders the host (setSelectedTenantIds).
		fireEvent.click(checkbox);

		// The very same DOM node must survive that re-render and keep focus.
		expect(screen.getByRole('checkbox', { name: 'Acme' })).toBe(checkbox);
		expect(document.activeElement).toBe(checkbox);
	});

	// F-M2 (#2341): the error branch rendered [errorContent, empty?, <ul>]
	// (3 children) while the data branch rendered [empty?, <ul>] (2 children),
	// so the <ul> sat at child index 2 vs 1. React reconciles positionally
	// inside the same Fragment, so flipping between the two branches destroyed
	// and rebuilt the <ul> — every row checkbox became a new DOM node and
	// keyboard focus fell back to <body>.
	test('keeps the same <ul> DOM node and focus when the query flips between data and held-data error', () => {
		const rows = [{ id: 't1', name: 'Acme', logoUrl: null }];
		mocks.useGlobalTenantUsersPickerQuery.mockReturnValue(pickerOf(rows));
		const { rerender } = renderHost();

		const checkbox = screen.getByRole('checkbox', { name: 'Acme' });
		checkbox.focus();
		expect(document.activeElement).toBe(checkbox);
		const ulBeforeError = screen.getByTestId('link-companies-options');

		// Flip to held-data + error (background refetch failure).
		mocks.useGlobalTenantUsersPickerQuery.mockReturnValue(
			staleErrorPicker(rows),
		);
		rerender(
			createElement(
				QueryClientProvider,
				{ client: new QueryClient() },
				createElement(LinkCompaniesDrawerHost, {
					userId: 'user-1',
					isOpen: true,
					onOpenChange: vi.fn<(isOpen: boolean) => void>(),
				}),
			),
		);

		// The <ul> must be the same DOM node, and the checkbox must still be focused.
		expect(screen.getByTestId('link-companies-options')).toBe(ulBeforeError);
		const checkboxAfterError = screen.getByRole('checkbox', { name: 'Acme' });
		expect(checkboxAfterError).toBe(checkbox);
		expect(document.activeElement).toBe(checkbox);

		// Flip back to data (retry succeeds).
		mocks.useGlobalTenantUsersPickerQuery.mockReturnValue(pickerOf(rows));
		rerender(
			createElement(
				QueryClientProvider,
				{ client: new QueryClient() },
				createElement(LinkCompaniesDrawerHost, {
					userId: 'user-1',
					isOpen: true,
					onOpenChange: vi.fn<(isOpen: boolean) => void>(),
				}),
			),
		);

		// Same <ul> DOM node again, same checkbox, focus preserved both ways.
		expect(screen.getByTestId('link-companies-options')).toBe(ulBeforeError);
		expect(screen.getByRole('checkbox', { name: 'Acme' })).toBe(checkbox);
		expect(document.activeElement).toBe(checkbox);
	});

	test('shows organizations already linked to the user as linked and not selectable', () => {
		mocks.useGlobalTenantUsersPickerQuery.mockReturnValue(
			pickerOf([
				{ id: 't1', name: 'Acme', logoUrl: null, isLinkedToUser: true },
				{ id: 't2', name: 'Globex', logoUrl: null, isLinkedToUser: false },
			]),
		);

		renderHost();

		// The API decides which rows are linked, whatever the page of the picker.
		expect(mocks.useGlobalTenantUsersPickerQuery).toHaveBeenCalledWith(
			expect.objectContaining({ linkedUserId: 'user-1' }),
			expect.anything(),
		);

		const linked = screen.getByRole('checkbox', { name: 'Acme' });
		expect(linked.getAttribute('aria-disabled')).toBe('true');
		expect(linked.getAttribute('aria-describedby')).toBeTruthy();
		const reasonId = linked.getAttribute('aria-describedby') ?? '';
		expect(document.getElementById(reasonId)?.textContent).toBe(
			'already-linked',
		);
		expect(
			screen
				.getByRole('checkbox', { name: 'Globex' })
				.getAttribute('aria-disabled'),
		).not.toBe('true');
	});

	test('labels the confirm button with the link verb, not the shared noun', () => {
		mocks.useGlobalTenantUsersPickerQuery.mockReturnValue(pickerOf([]));

		renderHost();

		expect(
			screen.getByRole('button', { name: 'link-companies-confirm' }),
		).toBeTruthy();
	});

	test('shows the error with a retry, and no rows, when the picker is refused with a 403', () => {
		mocks.useGlobalTenantUsersPickerQuery.mockReturnValue({
			data: undefined,
			isPending: false,
			isLoading: false,
			isFetching: false,
			isError: true,
			error: { status: 403, title: 'Forbidden', detail: 'denied' },
			refetch: vi.fn<() => void>(),
		});

		renderHost();

		expect(screen.getByTestId('link-companies-error')).toBeTruthy();
		expect(screen.queryByTestId('link-companies-options')).toBeNull();
	});
});
