/**
 * @vitest-environment jsdom
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { routeComponent } from '~/__tests__/support/render-route';
import type { TestLabelMap } from '~/lib/testing/test-label-map';

const pending = {
	isPending: true,
	isLoading: true,
	isFetching: true,
	isError: false,
	error: null,
	data: undefined as unknown,
	refetch: vi.fn(),
};

const settled = (data: unknown) => ({
	...pending,
	isPending: false,
	isLoading: false,
	isFetching: false,
	data,
});

const mocks = vi.hoisted(() => ({
	members: undefined as unknown,
	invitations: undefined as unknown,
	memberVariables: [] as { cursor?: string; size?: number }[],
}));

vi.mock('@tanstack/react-router', () => ({
	createFileRoute: () => (options: Record<string, unknown>) => ({
		...options,
		options,
	}),
}));

vi.mock('~/lib/query/tenants-for-picker', async () => {
	const actual = await vi.importActual<
		typeof import('~/lib/query/tenants-for-picker')
	>('~/lib/query/tenants-for-picker');
	return { ...actual, useResolvedWorkspaceTenantId: () => 'tenant-1' };
});

vi.mock('~/lib/query/tenant-members', async () => {
	const actual = await vi.importActual<
		typeof import('~/lib/query/tenant-members')
	>('~/lib/query/tenant-members');
	return {
		...actual,
		useTenantMembersQuery: (variables: { cursor?: string; size?: number }) => {
			mocks.memberVariables.push(variables);
			return mocks.members;
		},
		useTenantPendingInvitationsQuery: () => mocks.invitations,
	};
});

const EN_LABELS: TestLabelMap = {
	members: 'Members',
	'common:team-members': 'Team members',
	'common:pending-invitations': 'Pending invitations',
	'common:full-access': 'Full access',
	'common:standard-access': 'Standard access',
	'common:status-active': 'Active',
	'common:invitation-status-pending': 'Pending',
	'team-members-empty-title': 'No team members yet',
	'pending-invitations-empty-title': 'No pending invitations',
	'read-only': 'Read only',
};

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, string>) =>
			key === 'invited-by-on-expires'
				? `Invited by ${options?.name} on ${options?.date}`
				: (EN_LABELS[key] ?? key),
		i18n: { resolvedLanguage: 'en', language: 'en' },
	}),
}));

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { Route } from './members';

const TenantSettingsMembersPage = routeComponent(Route);

const memberItem = {
	id: 'user-1',
	userAccountId: 'account-1',
	email: 'ada@example.com',
	firstName: 'Ada',
	lastName: 'Lovelace',
	status: 'Active',
	isFullAccess: true,
	roles: [],
};

const invitationItem = {
	id: 'invitation-1',
	email: 'grace@example.com',
	scope: 'tenant',
	roles: [],
	// The API serializes the enum: the real wire casing is the PascalCase name.
	status: 'Pending',
	expiresAt: new Date('2026-12-31T00:00:00Z'),
	createdAt: new Date('2026-12-01T00:00:00Z'),
	invitedByName: 'Staff Admin',
};

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

describe('TenantSettingsMembersPage', () => {
	test('renders the real roster and pending invitation rows', () => {
		mocks.members = settled({ data: [memberItem], nextCursor: null });
		mocks.invitations = settled({ data: [invitationItem], nextCursor: null });
		render(<TenantSettingsMembersPage />);

		expect(screen.getByRole('heading', { name: 'Members' })).toBeTruthy();
		expect(screen.getByText('Team members')).toBeTruthy();
		expect(screen.getByText('Pending invitations')).toBeTruthy();
		expect(screen.getAllByTestId('account-read-only-badge').length).toBe(2);
		expect(screen.getByText('Ada Lovelace')).toBeTruthy();
		expect(screen.getByText('ada@example.com')).toBeTruthy();
		expect(screen.getByText('Full access')).toBeTruthy();
		expect(screen.getByText('grace@example.com')).toBeTruthy();
		// The inviter and the expiry render in the row's secondary line.
		expect(screen.getByText(/Invited by Staff Admin on/)).toBeTruthy();
		expect(screen.getByText(/2026/)).toBeTruthy();
		// The PascalCase wire status is normalized before translation.
		expect(screen.getByText('Pending')).toBeTruthy();
	});

	test('asks for the next cursor page and keeps the page size', () => {
		mocks.members = settled({ data: [memberItem], nextCursor: 'cursor-2' });
		mocks.invitations = settled({ data: [], nextCursor: null });
		render(<TenantSettingsMembersPage />);

		fireEvent.click(
			screen.getByTestId('tenant-settings-team-members-next-page'),
		);

		expect(mocks.memberVariables.at(-1)).toMatchObject({
			tenantId: 'tenant-1',
			cursor: 'cursor-2',
			size: 50,
			sortId: 'created_at',
			sortOrder: 'desc',
		});
	});

	test('shows an honest empty state per card when a list is empty', () => {
		mocks.members = settled({ data: [], nextCursor: null });
		mocks.invitations = settled({ data: [], nextCursor: null });
		render(<TenantSettingsMembersPage />);

		expect(
			screen.getByTestId('tenant-settings-team-members-empty'),
		).toBeTruthy();
		expect(
			screen.getByTestId('tenant-settings-pending-invitations-empty'),
		).toBeTruthy();
	});

	test('offers no pretend-to-work invite controls', () => {
		mocks.members = settled({ data: [memberItem], nextCursor: null });
		mocks.invitations = settled({ data: [], nextCursor: null });
		render(<TenantSettingsMembersPage />);

		expect(screen.queryAllByRole('textbox').length).toBe(0);
		expect(screen.queryByRole('button', { name: /invite/i })).toBeNull();
	});
});
