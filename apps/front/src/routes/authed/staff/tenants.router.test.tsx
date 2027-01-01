/**
 * @vitest-environment jsdom
 */

import {
	cleanup,
	fireEvent,
	screen,
	waitFor,
	within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
	type PreloadDestination,
	renderPreloadScenario,
	requestQueryParameters,
	widenOptions,
} from '~/__tests__/support/preload-harness';
import { respond } from '~/__tests__/support/preload-mocks';
import { Route as StaffTenantsRoute } from '~/routes/authed/staff/tenants';

/**
 * The real organisations route under a real router and a real address: the
 * sort and the filters must reach the address and survive a search, and an
 * empty page must step back. Only the Kiota transport is faked.
 */

vi.mock('~/lib/api-client/client-manager', () =>
	import('~/__tests__/support/preload-mocks').then((m) =>
		m.clientManagerModule(),
	),
);

const LIST = ['staff', 'tenants', 'get'] as const;
const LINK = 'open tenants';

const tenant = (id: string) => ({
	id,
	name: `Org ${id}`,
	code: id,
	status: 'active',
});

const openTenants = async (search: Record<string, string>) => {
	const { router } = renderPreloadScenario({
		destination: widenOptions<PreloadDestination>({
			linkTo: '/staff/tenants',
			linkSearch: search,
			path: '/staff/tenants',
			options: StaffTenantsRoute.options,
		}),
		linkLabel: LINK,
	});
	fireEvent.click(await screen.findByRole('link', { name: LINK }));
	await waitFor(() => {
		expect(screen.getByTestId('staff-tenants-table')).toBeTruthy();
	});
	return router;
};

const addressSearch = (router: { state: { location: { search: unknown } } }) =>
	router.state.location.search as Record<string, unknown>;

describe('staff tenants list at a real address', () => {
	beforeEach(() => {
		respond.mockImplementation((call) =>
			call.path.join('.') === 'auth.scopeAuthData.get'
				? { code: 'staff', isAdmin: true, permissions: ['*'] }
				: { data: [tenant('a'), tenant('b')], nextCursor: null, counts: {} },
		);
	});

	afterEach(() => {
		cleanup();
		respond.mockReset();
	});

	test('sorting writes the address and keeps the filter; a search keeps both', async () => {
		const router = await openTenants({ status: 'active' });

		const header = await screen.findByRole('columnheader', {
			name: /organi[sz]ation|name/i,
		});
		fireEvent.click(within(header).getByRole('button'));
		await waitFor(() => {
			expect(addressSearch(router).sort_id).toBe('name');
		});
		expect(addressSearch(router).status).toBe('active');

		const box = screen.getByRole('searchbox');
		fireEvent.change(box, { target: { value: 'acme' } });
		await waitFor(() => {
			expect(addressSearch(router).q).toBe('acme');
		});
		expect(addressSearch(router).status).toBe('active');
		expect(addressSearch(router).sort_id).toBe('name');
		expect(
			requestQueryParameters(respond, ...LIST).some(
				(parameters) => parameters.q === 'acme' && parameters.sortId === 'name',
			),
		).toBe(true);
	});

	test('an empty page steps back once, with no request in the normal case', async () => {
		respond.mockImplementation((call) => {
			const cursor = (call.args[0] as { queryParameters?: { cursor?: string } })
				?.queryParameters?.cursor;
			if (cursor === 'c2') {
				return { data: [], nextCursor: null, counts: {} };
			}
			return { data: [tenant('a')], nextCursor: 'c2', counts: {} };
		});
		await openTenants({});
		await screen.findAllByText('Org a');
		const firstLoadRequests = requestQueryParameters(respond, ...LIST).length;

		fireEvent.click(await screen.findByTestId('staff-tenants-table-next-page'));
		await waitFor(() => {
			expect(
				requestQueryParameters(respond, ...LIST).some(
					(parameters) => parameters.cursor === 'c2',
				),
			).toBe(true);
		});
		// The empty page is asked once, then page 1 is back (Next enabled again).
		await waitFor(() => {
			const next = screen.getByTestId(
				'staff-tenants-table-next-page',
			) as HTMLButtonElement;
			expect(next.disabled).toBe(false);
			expect(
				requestQueryParameters(respond, ...LIST).filter(
					(parameters) => parameters.cursor === 'c2',
				),
			).toHaveLength(1);
		});
		expect(screen.getAllByText('Org a').length).toBeGreaterThan(0);
		// Page 1 came from the cache: no other request than the empty page.
		expect(
			requestQueryParameters(respond, ...LIST).filter(
				(parameters) => parameters.cursor === undefined,
			),
		).toHaveLength(firstLoadRequests);
	});

	test('a cursor typed in the address is ignored: the first page loads', async () => {
		await openTenants({ cursor: 'typed-by-hand' });
		await screen.findAllByText('Org a');
		expect(
			requestQueryParameters(respond, ...LIST).every(
				(parameters) => parameters.cursor === undefined,
			),
		).toBe(true);
	});

	test('the pager is locked while rows are ticked', async () => {
		respond.mockImplementation((call) =>
			call.path.join('.') === 'auth.scopeAuthData.get'
				? { code: 'staff', isAdmin: true, permissions: ['*'] }
				: { data: [tenant('a')], nextCursor: 'c2', counts: {} },
		);
		await openTenants({});
		await screen.findAllByText('Org a');
		const isNextDisabled = () =>
			(screen.getByTestId('staff-tenants-table-next-page') as HTMLButtonElement)
				.disabled;
		expect(isNextDisabled()).toBe(false);

		fireEvent.click((await screen.findAllByRole('checkbox'))[0]);
		await waitFor(() => {
			expect(isNextDisabled()).toBe(true);
		});
	});

	test('a sort picked while the typed search waits keeps both in the address', async () => {
		const router = await openTenants({});
		await screen.findAllByText('Org a');
		fireEvent.change(screen.getByRole('searchbox'), {
			target: { value: 'acme' },
		});
		const header = await screen.findByRole('columnheader', {
			name: /organi[sz]ation|name/i,
		});
		fireEvent.click(within(header).getByRole('button'));
		await waitFor(() => {
			expect(addressSearch(router).q).toBe('acme');
		});
		expect(addressSearch(router).sort_id).toBe('name');
	});

	test('sorting is locked while rows are ticked: the ticks stay', async () => {
		const router = await openTenants({});
		await screen.findAllByText('Org a');
		fireEvent.click(screen.getAllByRole('checkbox')[1]!);
		const header = await screen.findByRole('columnheader', {
			name: /organi[sz]ation|name/i,
		});
		const sortButton = within(header).getByRole('button') as HTMLButtonElement;
		await waitFor(() => {
			expect(sortButton.disabled).toBe(true);
		});
		fireEvent.click(sortButton);
		expect(addressSearch(router).sort_id).toBeUndefined();
		expect(
			screen
				.getAllByRole('checkbox')
				.filter((box) => box.getAttribute('aria-checked') === 'true'),
		).toHaveLength(1);
	});
});
