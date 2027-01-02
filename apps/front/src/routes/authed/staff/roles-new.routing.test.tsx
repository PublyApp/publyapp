/**
 * @vitest-environment jsdom
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	Outlet,
	RouterProvider,
} from '@tanstack/react-router';
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
	type FakeClientCall,
	type FakeResponse,
	widenOptions,
} from '~/__tests__/support/preload-harness';
import { respond } from '~/__tests__/support/preload-mocks';
import { Route } from '~/routes/authed/staff/roles-new';

/**
 * The new role form on the real router, form and mutation; only the API is
 * faked. The leave prompt depends on when React renders between the end of the
 * save and the navigation, which a mocked router cannot show.
 */
vi.mock('~/lib/api-client/client-manager', () =>
	import('~/__tests__/support/preload-mocks').then((m) =>
		m.clientManagerModule(),
	),
);

const LIST = '/staff/roles';
const FORM = '/staff/roles/new';
const PROMPT = 'unsaved-changes-dialog-title';

const permission = (key: string, name: string) => ({
	key,
	name,
	description: null,
});
const CATALOG = {
	additionalData: {
		users: {
			read: permission('staff.users.read', 'Read users'),
			invite: permission('staff.users.invite', 'Invite users'),
		},
		tenants: { list: permission('staff.tenants.list', 'List organizations') },
	},
};

const isCreate = (call: FakeClientCall): boolean => call.path.at(-1) === 'post';
const createCalls = () =>
	respond.mock.calls.map(([call]) => call).filter(isCreate);

const answerCreateWith = (answer: () => FakeResponse) => {
	respond.mockImplementation((call) => (isCreate(call) ? answer() : CATALOG));
};

const refuse = (): FakeResponse => {
	throw Object.assign(new Error('refused'), {
		status: 422,
		responseStatusCode: 422,
		title: 'Validation failed',
		errors: { Name: ['Name refused.'] },
	});
};

const renderForm = async () => {
	const rootRoute = createRootRoute({
		component: () => <Outlet />,
		staticData: { crumbs: 'shell' },
	});
	const listRoute = createRoute({
		getParentRoute: () => rootRoute,
		path: LIST,
		staticData: { crumbs: 'shell' },
		component: () => <p>roles list</p>,
	});
	const formRoute = createRoute(
		widenOptions<Parameters<typeof createRoute>[0]>({
			getParentRoute: () => rootRoute,
			path: FORM,
			staticData: { crumbs: 'shell' },
			component: Route.options.component,
		}),
	);
	const router = createRouter(
		widenOptions<Parameters<typeof createRouter>[0]>({
			routeTree: rootRoute.addChildren([listRoute, formRoute]),
			history: createMemoryHistory({ initialEntries: [FORM] }),
		}),
	);
	render(
		<QueryClientProvider
			client={
				new QueryClient({ defaultOptions: { queries: { retry: false } } })
			}
		>
			<RouterProvider router={router} />
		</QueryClientProvider>,
	);
	await screen.findByRole('checkbox', { name: 'Read users' });

	return { path: () => router.state.location.pathname };
};

const nameField = () =>
	screen.getByRole<HTMLInputElement>('textbox', { name: 'role-name' });
const tick = (name: string) =>
	fireEvent.click(screen.getByRole('checkbox', { name }));
const fillForm = () => {
	fireEvent.change(nameField(), { target: { value: 'Support' } });
	tick('Read users');
};
const save = () =>
	fireEvent.click(screen.getByRole('button', { name: 'create-role' }));
const leave = () =>
	fireEvent.click(screen.getByRole('link', { name: 'back-to-staff-roles' }));

vi.mock('~/lib/permissions/use-staff-rights', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/permissions/use-staff-rights')>();
	const { VIEWERS } = await import('~/__tests__/support/staff-viewer');
	return {
		...actual,
		useStaffRights: () => ({
			...actual.toStaffRights(VIEWERS.full),
			isReady: true,
		}),
	};
});

describe('new staff role on the real router', () => {
	beforeEach(() => answerCreateWith(() => ({ roleId: 'role-1' })));

	afterEach(() => {
		cleanup();
		respond.mockReset();
	});

	test('a saved role ends on the list without the leave prompt', async () => {
		const { path } = await renderForm();
		fillForm();
		save();

		expect(await screen.findByText('roles list')).toBeTruthy();
		expect(path()).toBe(LIST);
		expect(screen.queryByText(PROMPT)).toBeNull();
		expect(createCalls()).toHaveLength(1);
	});

	test('leaving a dirty form asks, and cancel stays with the draft', async () => {
		const { path } = await renderForm();
		fillForm();
		leave();

		expect(await screen.findByText(PROMPT)).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: 'cancel' }));

		await waitFor(() => expect(screen.queryByText(PROMPT)).toBeNull());
		expect(path()).toBe(FORM);
		expect(nameField().value).toBe('Support');
	});

	test('a refused save keeps asking, and the retry still reaches the list', async () => {
		answerCreateWith(refuse);
		const { path } = await renderForm();
		fillForm();
		save();
		await screen.findByText('Name refused.');

		leave();
		expect(await screen.findByText(PROMPT)).toBeTruthy();
		expect(path()).toBe(FORM);
		fireEvent.click(screen.getByRole('button', { name: 'cancel' }));
		await waitFor(() => expect(screen.queryByText(PROMPT)).toBeNull());

		answerCreateWith(() => ({ roleId: 'role-1' }));
		save();
		expect(await screen.findByText('roles list')).toBeTruthy();
	});

	test('« select all » keeps the ticks of the other modules', async () => {
		await renderForm();
		fillForm();
		const [box] = screen
			.getByTestId('permission-module-tenants')
			.querySelectorAll<HTMLElement>('[role="checkbox"]');
		fireEvent.click(box!);
		save();

		await screen.findByText('roles list');
		expect(JSON.stringify(createCalls()[0]?.args[0])).toContain(
			'staff.users.read',
		);
		expect(JSON.stringify(createCalls()[0]?.args[0])).toContain(
			'staff.tenants.list',
		);
	});

	test('a ticked row is highlighted, the others are not', async () => {
		await renderForm();
		tick('Read users');

		const row = (key: string) => screen.getByTestId(`permission-row-${key}`);
		expect(row('staff.users.read').dataset.changed).toBe('true');
		expect(row('staff.users.invite').dataset.changed).toBeUndefined();
	});

	test('the form is locked while the role is being saved', async () => {
		let finish: (answer: FakeResponse) => void = () => {};
		const pending = new Promise<FakeResponse>((resolve) => {
			finish = resolve;
		});
		answerCreateWith(() => widenOptions<FakeResponse>(pending));
		await renderForm();
		fillForm();
		save();

		await waitFor(() => expect(createCalls()).toHaveLength(1));
		await waitFor(() =>
			expect(
				screen
					.getByRole('checkbox', { name: 'Invite users' })
					.getAttribute('aria-readonly'),
			).toBe('true'),
		);
		expect(nameField().disabled).toBe(true);

		finish({ roleId: 'role-1' });
		expect(await screen.findByText('roles list')).toBeTruthy();
	});
});
