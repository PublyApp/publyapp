/**
 * @vitest-environment jsdom
 */
import {
	QueryClient,
	QueryClientProvider,
	skipToken,
} from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { router } from 'react-query-kit';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { StubApiClient } from '~/test-helpers/stub-api-client';

vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({
		getOrCreateClient: (tenantId: string) =>
			({ marker: tenantId }) satisfies StubApiClient,
	}),
}));

import { tenant } from './kit';

type Variables = {
	tenantId: string;
	roleId?: string;
	userId?: string;
	q?: string;
	status?: string;
	sortId?: string;
	cursor?: string;
	pageIndex?: number;
	size?: number;
	startDate?: string;
};

type Props = { variables: Variables | typeof skipToken; enabled: boolean };

/** Requests stay open until the test settles them, so « loading » is a state
 * the test holds instead of a race. */
const setup = (initial: Variables, warmed?: Variables) => {
	const open = new Map<
		string,
		{ resolve: (rows: string) => void; reject: (error: Error) => void }
	>();
	const api = router(['tenant', 'demo'], {
		list: tenant.query<string, Variables>({
			fetch: (_client, variables) =>
				new Promise<string>((resolve, reject) => {
					open.set(JSON.stringify(variables), { resolve, reject });
				}),
		}),
	});
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	if (warmed) {
		queryClient.setQueryData(api.list.getKey(warmed), 'acme page 1');
	}
	const wrapper = ({ children }: { children: ReactNode }) => (
		<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
	);
	const initialProps: Props = { variables: initial, enabled: true };
	const hook = renderHook(
		(props: Props) => {
			// Read in render: a query only re-renders for the fields it saw read.
			const { data, isPending, isPlaceholderData, status } =
				api.list.useQuery(props);
			return { data, isPending, isPrevious: isPlaceholderData, status };
		},
		{ wrapper, initialProps },
	);
	const request = async (variables: Variables) => {
		const key = JSON.stringify(variables);
		await waitFor(() => expect(open.has(key)).toBe(true));
		const found = open.get(key);
		if (!found) {
			throw new Error(`no request for ${key}`);
		}
		return found;
	};

	return {
		queryClient,
		show: (variables: Props['variables'], isEnabled = true) =>
			hook.rerender({ variables, enabled: isEnabled }),
		answer: async (variables: Variables, rows: string) => {
			const { resolve } = await request(variables);
			await act(async () => resolve(rows));
			await waitFor(() => expect(hook.result.current.data).toBe(rows));
		},
		fail: async (variables: Variables) => {
			const { reject } = await request(variables);
			await act(async () => reject(new Error('refused')));
		},
		seen: () => {
			const { status: _status, ...seen } = hook.result.current;
			return seen;
		},
		status: () => hook.result.current.status,
	};
};

const FIRST: Variables = {
	tenantId: 'acme',
	sortId: 'name',
	cursor: undefined,
	size: 20,
};
const KEPT = { data: 'acme page 1', isPending: false, isPrevious: true };
const SKELETON = { data: undefined, isPending: true, isPrevious: false };

afterEach(cleanup);

describe('the previous page of a paged list', () => {
	test('the first load has nothing to keep', () => {
		expect(setup(FIRST).seen()).toEqual(SKELETON);
	});

	test.each([
		['page', { cursor: 'c2' }],
		['page index', { pageIndex: 1 }],
		['sort', { sortId: 'email' }],
		['search', { q: 'ann' }],
		['filter', { status: 'active' }],
		['page size', { size: 50 }],
	])('a new %s keeps the rows until its own arrive', async (_name, change) => {
		const list = setup(FIRST);
		await list.answer(FIRST, 'acme page 1');
		const next = { ...FIRST, ...change };

		list.show(next);

		expect(list.seen()).toEqual(KEPT);
		await list.answer(next, 'acme next');
		expect(list.seen().isPrevious).toBe(false);
	});

	test('a first page warmed by a route loader, without a cursor, is kept too', () => {
		const list = setup(FIRST, { tenantId: 'acme', sortId: 'name', size: 20 });
		expect(list.seen().data).toBe('acme page 1');

		list.show({ ...FIRST, cursor: 'c2' });

		expect(list.seen()).toEqual(KEPT);
	});

	test('a failed page is an error, not the previous rows', async () => {
		const list = setup(FIRST);
		await list.answer(FIRST, 'acme page 1');
		const next = { ...FIRST, cursor: 'c2' };
		list.show(next);

		await list.fail(next);

		await waitFor(() => expect(list.status()).toBe('error'));
		expect(list.seen().data).toBeUndefined();
	});

	test.each([
		['organisation', { tenantId: 'globex' }],
		['role', { roleId: 'admin' }],
		['user', { userId: 'ann' }],
		['unknown variable', { brandNew: 'x' }],
	])('another %s never shows these rows', async (_name, change) => {
		const list = setup(FIRST);
		await list.answer(FIRST, 'acme page 1');

		list.show({ ...FIRST, ...change });

		expect(list.seen()).toEqual(SKELETON);
	});

	test('switching organisation while a page loads drops the kept rows', async () => {
		const list = setup(FIRST);
		await list.answer(FIRST, 'acme page 1');
		list.show({ ...FIRST, cursor: 'c2' });
		expect(list.seen()).toEqual(KEPT);

		list.show({ ...FIRST, tenantId: 'globex' });

		expect(list.seen()).toEqual(SKELETON);
	});

	test('an unresolved organisation shows nothing', async () => {
		const list = setup(FIRST);
		await list.answer(FIRST, 'acme page 1');

		list.show(skipToken);

		expect(list.seen()).toEqual(SKELETON);
	});

	test('rows of a session whose cache was cleared are not kept', async () => {
		const list = setup(FIRST);
		await list.answer(FIRST, 'acme page 1');
		list.queryClient.clear();

		list.show({ ...FIRST, cursor: 'c2' });

		expect(list.seen()).toEqual(SKELETON);
	});

	test('a query that is not allowed to load keeps nothing', async () => {
		const list = setup(FIRST);
		await list.answer(FIRST, 'acme page 1');

		list.show({ ...FIRST, q: 'ann' }, false);

		expect(list.seen()).toEqual(SKELETON);
	});

	test('a query that does not page is left alone', async () => {
		const figure = { tenantId: 'acme', size: 1, startDate: '2026-01-01' };
		const list = setup(figure);
		await list.answer(figure, 'january');

		list.show({ ...figure, startDate: '2026-02-01' });

		expect(list.seen()).toEqual(SKELETON);
	});
});
