/**
 * @vitest-environment jsdom
 */
import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
	routeComponent,
	routeValidateSearch,
} from '~/__tests__/support/render-route';
import type { PermissionGroup } from '~/lib/permissions/permission-group-columns';
import type { StaffTenantRoleRow } from '~/lib/query/staff-tenant-roles';
import type { TestLabelMap } from '~/lib/testing/test-label-map';

type RoleRow = StaffTenantRoleRow;
type QueryData =
	| { rows: RoleRow[]; nextCursor: string | null }
	| { role: RoleRow | null; keys: string[] }
	| PermissionGroup[];

type QueryMock = {
	isPending: boolean;
	isLoading: boolean;
	isFetching: boolean;
	isError: boolean;
	error: Error | null;
	data: QueryData | undefined;
	refetch: () => void;
};

const query = (patch: Partial<QueryMock>): QueryMock => ({
	isPending: false,
	isLoading: false,
	isFetching: false,
	isError: false,
	error: null,
	data: undefined,
	refetch: vi.fn<() => void>(),
	...patch,
});
const pending = query({ isPending: true, isLoading: true, isFetching: true });
const settled = (data: QueryData) => query({ data });

type MocksState = {
	roles: QueryMock | undefined;
	catalog: QueryMock | undefined;
	role: QueryMock | undefined;
	search: { role?: string };
	permissions: { status: string; can: () => boolean };
	rolesVariables: { cursor?: string; size?: number }[];
};

const mocks = vi.hoisted(() => {
	const state: MocksState = {
		roles: undefined,
		catalog: undefined,
		role: undefined,
		search: {},
		permissions: { status: 'ready', can: () => true },
		rolesVariables: [],
	};

	return state;
});

vi.mock('@tanstack/react-router', () => ({
	createFileRoute: () => (options: Record<string, unknown>) => ({
		...options,
		options,
		useSearch: () => mocks.search,
	}),
	useRouter: () => ({ navigate: vi.fn<() => void>() }),
	Link: ({
		children,
		search,
		resetScroll,
		...rest
	}: {
		children: ReactNode;
		search?: { role: string };
		resetScroll?: boolean;
	}) => (
		<a href={`?role=${search?.role}`} data-reset-scroll={resetScroll} {...rest}>
			{children}
		</a>
	),
}));

vi.mock('~/lib/permissions/use-permissions', () => ({
	usePermissions: () => mocks.permissions,
}));

vi.mock('~/lib/query/tenants-for-picker', async () => {
	const actual = await vi.importActual<
		typeof import('~/lib/query/tenants-for-picker')
	>('~/lib/query/tenants-for-picker');
	return { ...actual, useResolvedWorkspaceTenantId: () => 'tenant-1' };
});

vi.mock('~/lib/query/tenant-roles', async () => {
	const actual = await vi.importActual<
		typeof import('~/lib/query/tenant-roles')
	>('~/lib/query/tenant-roles');
	return {
		...actual,
		useTenantRolesQuery: (variables: { cursor?: string; size?: number }) => {
			mocks.rolesVariables.push(variables);
			return mocks.roles;
		},
		useTenantPermissionCatalogQuery: () => mocks.catalog,
		useTenantRoleQuery: () => mocks.role,
	};
});

const EN_LABELS: TestLabelMap = {
	'common:owner-chip-label': 'Owner',
	'roles-and-permissions': 'Roles & permissions',
	'common:roles': 'Roles',
	'common:permissions': 'Permissions',
	'common:role': 'Role',
	'common:description': 'Description',
	'common:members': 'Members',
	'common:access': 'Access',
	'common:full-access': 'Full access',
	'common:custom': 'Custom',
	'common:no-description-provided': 'No description provided.',
	'common:no-permissions-available': 'No permission keys are available.',
	'no-permissions-available': 'No permission keys are available.',
	'common:no-access-title': 'Access denied',
	'roles-empty-title': 'No roles yet',
	'system-role-full-access-description': 'Grants every permission.',
	'role-permissions-title': 'Permissions of {{name}}',
	'role-permissions-total': 'granted',
	'read-only': 'Read only',
};

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, values?: { name?: string }) =>
			(EN_LABELS[key] ?? key).replace('{{name}}', values?.name ?? ''),
		i18n: { resolvedLanguage: 'en', language: 'en' },
	}),
}));

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { Route } from './roles';

const TenantSettingsRolesPage = routeComponent(Route);

const owner = {
	id: 'role-1',
	name: 'Owner',
	description: 'Everything',
	isDefault: false,
	isFullAccess: true,
	userAccountCount: 2,
	permissionsCount: 14,
};
const editor = {
	id: 'role-2',
	name: 'Editor',
	description: null,
	isDefault: false,
	isFullAccess: false,
	userAccountCount: 5,
	permissionsCount: 1,
};

const group = {
	moduleKey: 'posts',
	moduleLabel: 'Posts',
	options: [
		{ key: 'tenant.posts.view', label: 'View', description: null },
		{ key: 'tenant.posts.publish', label: 'Publish', description: null },
	],
};

/** The `data-granted` flag sits on the state icon inside the row. */
const grantedOf = (key: string) =>
	screen
		.getByTestId(`tenant-permission-row-${key}`)
		.querySelector('[data-granted]')
		?.getAttribute('data-granted');

const reset = () => {
	mocks.roles = settled({ rows: [owner, editor], nextCursor: null });
	mocks.catalog = settled([group]);
	mocks.role = settled({ role: editor, keys: ['tenant.posts.view'] });
	mocks.search = {};
	mocks.permissions = { status: 'ready', can: () => true };
	mocks.rolesVariables = [];
};

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
	reset();
});

describe('TenantSettingsRolesPage', () => {
	test('lists the roles with members, permissions and access', () => {
		reset();
		render(<TenantSettingsRolesPage />);

		expect(
			screen.getByRole('heading', { name: 'Roles & permissions' }),
		).toBeTruthy();
		expect(screen.getByText('Owner')).toBeTruthy();
		expect(screen.getByText('Editor')).toBeTruthy();
		expect(screen.getByText('Full access')).toBeTruthy();
		expect(screen.getByText('Custom')).toBeTruthy();
		expect(screen.getByText('14')).toBeTruthy();
		expect(screen.getByText('No description provided.')).toBeTruthy();
		expect(screen.queryByTestId('tenant-settings-role-permissions')).toBeNull();
		// The permissions open under the list: the page must not jump.
		expect(
			screen
				.getByTestId('tenant-role-link-role-2')
				.getAttribute('data-reset-scroll'),
		).toBe('false');
	});

	test('asks for the next cursor page', () => {
		reset();
		mocks.roles = settled({ rows: [owner], nextCursor: 'cursor-2' });
		render(<TenantSettingsRolesPage />);

		fireEvent.click(
			screen.getByTestId('tenant-settings-roles-table-next-page'),
		);

		expect(mocks.rolesVariables.at(-1)).toMatchObject({
			cursor: 'cursor-2',
			size: 50,
		});
	});

	test('shows the empty state when the tenant has no role', () => {
		reset();
		mocks.roles = settled({ rows: [], nextCursor: null });
		render(<TenantSettingsRolesPage />);

		expect(screen.getByText('No roles yet')).toBeTruthy();
	});

	test('shows the shared table skeleton while the list loads', () => {
		reset();
		mocks.roles = pending;
		render(<TenantSettingsRolesPage />);

		expect(
			screen.getByTestId('tenant-settings-roles-table-loading'),
		).toBeTruthy();
	});

	test('shows the error state with a retry when the list fails', () => {
		reset();
		const error = new Error('boom');
		mocks.roles = query({ isError: true, error });
		render(<TenantSettingsRolesPage />);

		expect(
			screen.getByTestId('tenant-settings-roles-table-error'),
		).toBeTruthy();
		expect(screen.getByRole('alert')).toBeTruthy();
		expect(screen.queryByText('Owner')).toBeNull();

		fireEvent.click(
			within(screen.getByTestId('tenant-settings-roles-table-error')).getByRole(
				'button',
			),
		);

		expect(mocks.roles?.refetch).toHaveBeenCalledTimes(1);
	});

	test('shows the access-denied view without the roles.view permission', () => {
		reset();
		mocks.permissions = { status: 'ready', can: () => false };
		render(<TenantSettingsRolesPage />);

		expect(screen.getByTestId('view-403')).toBeTruthy();
		expect(screen.queryByTestId('tenant-settings-roles-page')).toBeNull();
	});

	test('keeps the page, not the access-denied view, when the permissions fail to load', () => {
		reset();
		mocks.permissions = { status: 'error', can: () => false };
		render(<TenantSettingsRolesPage />);

		expect(screen.getByTestId('tenant-settings-roles-page')).toBeTruthy();
		expect(screen.queryByTestId('view-403')).toBeNull();
	});

	test('renders the read-only matrix of the selected role', () => {
		reset();
		mocks.search = { role: 'role-2' };
		render(<TenantSettingsRolesPage />);

		expect(
			screen.getByRole('heading', { name: 'Permissions of Editor' }),
		).toBeTruthy();
		expect(grantedOf('tenant.posts.view')).toBe('true');
		expect(grantedOf('tenant.posts.publish')).toBe('false');
		expect(
			screen
				.getByTestId('tenant-role-link-role-2')
				.getAttribute('aria-current'),
		).toBe('true');
		expect(
			screen
				.getByTestId('tenant-role-link-role-1')
				.getAttribute('aria-current'),
		).toBeNull();
		expect(screen.getByText('1 / 2')).toBeTruthy();
		// Read-only: nothing to toggle, save or clear.
		expect(screen.queryAllByRole('checkbox').length).toBe(0);
	});

	test('a full-access role shows its name and the full-access note, not a ticked matrix, even when it is not on the list page', () => {
		reset();
		mocks.search = { role: 'role-1' };
		// The list page holds only the editor: the role comes from its own query.
		mocks.roles = settled({ rows: [editor], nextCursor: null });
		mocks.role = settled({ role: owner, keys: [] });
		render(<TenantSettingsRolesPage />);

		expect(
			screen.getByRole('heading', { name: 'Permissions of Owner' }),
		).toBeTruthy();
		expect(screen.getByTestId('tenant-role-full-access-note')).toBeTruthy();
		expect(
			screen.queryByTestId('tenant-permission-row-tenant.posts.view'),
		).toBeNull();
	});

	test('a role with no grant still shows the matrix, all not granted', () => {
		reset();
		mocks.search = { role: 'role-2' };
		mocks.role = settled({ role: editor, keys: [] });
		render(<TenantSettingsRolesPage />);

		expect(screen.getByText('0 / 2')).toBeTruthy();
		expect(grantedOf('tenant.posts.view')).toBe('false');
	});

	test('shows the empty catalog message', () => {
		reset();
		mocks.search = { role: 'role-2' };
		mocks.catalog = settled([]);
		render(<TenantSettingsRolesPage />);

		expect(screen.getByText('No permission keys are available.')).toBeTruthy();
	});
});

describe('tenant roles route search', () => {
	test('keeps a non-empty role id and drops anything else', () => {
		const validateSearch = routeValidateSearch(Route);

		expect(validateSearch({ role: 'role-1' })).toEqual({ role: 'role-1' });
		expect(validateSearch({ role: '' })).toEqual({});
		expect(validateSearch({ role: 3 })).toEqual({});
	});
});
