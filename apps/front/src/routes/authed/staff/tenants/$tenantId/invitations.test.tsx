/**
 * @vitest-environment jsdom
 */
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';
import type { JSX } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { isStaffTenantInvitationRevocable } from '~/lib/query/staff-tenant-invitations';
import type {
	StaffTenantInvitationRow,
	toStaffTenantInvitationRows,
	useRevokeStaffTenantInvitationMutation,
	useStaffTenantInvitationsQuery,
} from '~/lib/query/staff-tenant-invitations';
import type {
	toStaffTenantDetails,
	useStaffTenantDetailsQuery,
} from '~/lib/query/staff-tenants';
import type {
	TestLocaleLabelMap,
	TestLabelMap,
} from '~/lib/testing/test-label-map';
import { stubHookResult } from '~/test-helpers/stub-hook-result';

const mocks = vi.hoisted(() => ({
	// One router for every render: a new one would drop a pending search write.
	router: {},
	viewer:
		'full' as keyof typeof import('~/__tests__/support/staff-viewer').VIEWERS,
	invalidateQueries: vi.fn<(filters: unknown) => Promise<void>>(),
	search: {},
	navigate: vi.fn<(options: Record<string, unknown>) => Promise<void>>(),
	downloadFile:
		vi.fn<
			(file: { data: BlobPart; fileName: string; mimeType: string }) => void
		>(),
	tenantId: '11111111-1111-1111-1111-111111111111',
	toStaffTenantDetails: vi.fn<typeof toStaffTenantDetails>(),
	useStaffTenantDetailsQuery: vi.fn<typeof useStaffTenantDetailsQuery>(),
	toStaffTenantInvitationRows: vi.fn<typeof toStaffTenantInvitationRows>(),
	useStaffTenantInvitationsQuery:
		vi.fn<typeof useStaffTenantInvitationsQuery>(),
	useRevokeStaffTenantInvitationMutation:
		vi.fn<typeof useRevokeStaffTenantInvitationMutation>(),
	shouldLogoutForFailure: vi.fn<(error: unknown) => boolean>(() => false),
	invalidateAllStaffTenantScopes: vi
		.fn<(queryClient: unknown) => Promise<void>>()
		.mockResolvedValue(undefined),
	inviteHostIsOpen: false,
	inviteHostOnOpenChange: (_isOpen: boolean) => {},
	inviteHostOnInvited: () => {},
	displayMutationFeedback: vi
		.fn<(intent: { kind: string }) => Promise<void>>()
		.mockResolvedValue(undefined),
}));

let currentLanguage = 'en';

const translationsByLanguage: TestLocaleLabelMap = {
	en: {
		admin: 'Admin',
		access: 'Access',
		user: 'User',
	},
	fr: {
		admin: 'Administrateur',
		access: 'Accès',
		user: 'Utilisateur',
	},
};

vi.mock('@tanstack/react-query', () => ({
	useQueryErrorResetBoundary: () => ({ reset: vi.fn<() => void>() }),
	useQueryClient: () => ({
		invalidateQueries: mocks.invalidateQueries,
	}),
}));

vi.mock('@tanstack/react-router', () => ({
	useRouter: () => mocks.router,
	createFileRoute: () => (options: Record<string, unknown>) => ({
		...options,
		options,
		useNavigate: () => mocks.navigate,
		useParams: () => ({
			tenantId: mocks.tenantId,
		}),
		useSearch: () => mocks.search,
	}),
	Link: ({
		children,
		to,
		params,
		search,
		...props
	}: {
		children: React.ReactNode;
		to: string;
		params?: Record<string, string>;
		search?: Record<string, string>;
	}) => {
		let href = to;

		for (const [key, value] of Object.entries(params ?? {})) {
			href = href.replace(`$${key}`, value);
		}

		const query = new URLSearchParams(search ?? {}).toString();
		if (query.length > 0) {
			href = `${href}?${query}`;
		}

		return (
			<a href={href} {...props}>
				{children}
			</a>
		);
	},
}));

const TRANSLATIONS: TestLabelMap = {
	access: 'Access',
	role: 'Role',
	basics: 'Basics',
	roles: 'Roles',
	invitations: 'Invitations',
	users: 'Users',
	'pending-invitations': 'Pending invitations',
	'tenant-invitations-tab-description':
		"People invited to this workspace who haven't joined yet.",
	'invite-people': 'Invite people',
	invitee: 'Invitee',
	'invited-by': 'Invited by',
	expires: 'Expires',
	status: 'Status',
	actions: 'Actions',
	revoke: 'Revoke',
	'revoke-invitation': 'Revoke invitation',
	'revoke-invitation-confirm-description':
		'This will revoke the invitation. The invited user will no longer be able to accept it.',
	'actions-for': 'Actions for {{name}}',
	invitation: 'Invitation',
	'tenant-invitations-table-aria-label': 'Tenant invitations',
	'error-500-code': '500 — Server Error',
	'tenant-details-error-title': 'Unable to load this tenant',
	'tenant-response-incomplete': 'The tenant response was incomplete.',
	'staff-revoke': 'Revoke',
	'revoke-invitation-success': 'Invitation revoked.',
	'all-statuses': 'All statuses',
	pending: 'Pending',
	accepted: 'Accepted',
	expired: 'Expired',
	revoked: 'Revoked',
	'status-unknown': 'Unknown',
	clear: 'Clear',
	'created-at': 'Created at',
	'search-invitations': 'Search invitations',
	'tenant-invitations-empty-title': 'No pending invitations',
	'tenant-invitations-empty-description':
		'Invite people to this workspace and track their invitations here.',
	'invitations-pending-count-chip': '{{count}} pending',
	'select-row-named': 'Select {{name}}',
	'select-all-rows': 'Select all rows',
	'selected-count': '{{count}} selected',
	'clear-selection': 'Clear selection',
	'select-all-visible': 'Select all {{count}}',
	'export-selected': 'Export selected',
};

vi.mock('~/utils/download-file', () => ({
	downloadFile: mocks.downloadFile,
	formatExportDateStamp: () => '2026-07-12',
}));

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, unknown>) => {
			let text =
				translationsByLanguage[currentLanguage]?.[key] ??
				TRANSLATIONS[key] ??
				key;
			if (!options) {
				return text;
			}

			for (const [optionKey, value] of Object.entries(options)) {
				text = text.replaceAll(`{{${optionKey}}}`, String(value));
			}
			return text;
		},
		i18n: {
			language: currentLanguage,
		},
	}),
}));

vi.mock('~/components/error-views/LogoutRedirect', () => ({
	LogoutRedirect: () => <div data-testid="logout-redirect">logout</div>,
}));

vi.mock('~/components/error-views/View403', () => ({
	View403: () => <div data-testid="forbidden-view">forbidden</div>,
}));

vi.mock('~/lib/permissions/use-staff-rights', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/permissions/use-staff-rights')>();
	const { VIEWERS } = await import('~/__tests__/support/staff-viewer');
	return {
		...actual,
		useStaffRights: () => actual.toStaffRights(VIEWERS[mocks.viewer]),
	};
});

vi.mock('~/lib/query/staff-tenant-invitations', () => ({
	// The page passes this leaf to its stubbed query spec as an opaque
	// `options` reference, so an empty leaf is enough.
	staffTenantInvitationsApi: { list: {} },
	isStaffTenantInvitationRevocable: (row: { status: string | null }) =>
		row.status?.trim().toLowerCase() === 'pending',
	toStaffTenantInvitationRows: mocks.toStaffTenantInvitationRows,
	useStaffTenantInvitationsQuery: mocks.useStaffTenantInvitationsQuery,
	useRevokeStaffTenantInvitationMutation:
		mocks.useRevokeStaffTenantInvitationMutation,
}));

vi.mock('~/lib/query/staff-tenants', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/query/staff-tenants')>();
	return {
		...actual,
		invalidateAllStaffTenantScopes: mocks.invalidateAllStaffTenantScopes,
		toStaffTenantDetails: mocks.toStaffTenantDetails,
		useStaffTenantDetailsQuery: mocks.useStaffTenantDetailsQuery,
	};
});

vi.mock('@org/shared-ts/lib/should-logout-for-failure', () => ({
	shouldLogoutForFailure: mocks.shouldLogoutForFailure,
}));

vi.mock('./_invite-user-drawer-host', () => ({
	InviteTenantUserDrawerHost: ({
		isOpen,
		onOpenChange,
		onInvited,
	}: {
		isOpen: boolean;
		onOpenChange: (isOpen: boolean) => void;
		onInvited?: () => void;
	}) => {
		mocks.inviteHostIsOpen = isOpen;
		mocks.inviteHostOnOpenChange = onOpenChange;
		mocks.inviteHostOnInvited = onInvited ?? (() => undefined);

		if (isOpen) {
			return <div data-testid="invite-drawer-open" />;
		}
		return null;
	},
}));

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	displayMutationFeedback: mocks.displayMutationFeedback,
}));

import {
	renderRouteComponent,
	routeComponent,
	routeValidateSearch,
} from '~/__tests__/support/render-route';
import { routerEvents } from '~/__tests__/support/router-events';

Object.assign(mocks.router, {
	...routerEvents,
	history: { location: { state: { __TSR_index: 0 } } },
	invalidate: vi.fn<() => void>(),
});
import { buildQueryResult } from '~/test-helpers/build-query-result';

import {
	createTenantInvitationColumns as createColumns,
	isInvitationExpiringSoon,
} from './_invitation-columns';
import { Route } from './invitations';

const buildInvitationRow = (
	overrides: Partial<StaffTenantInvitationRow> &
		Pick<StaffTenantInvitationRow, 'id' | 'email'>,
): StaffTenantInvitationRow => ({
	status: 'Pending',
	scope: 'Tenant',
	roleName: null,
	roles: [],
	roleNames: [],
	invitedByName: 'Taylor Smith',
	acceptedAt: null,
	createdAt: null,
	expiresAt: null,
	...overrides,
});

describe('staff tenant invitations route', () => {
	beforeEach(() => {
		mocks.viewer = 'full';
		// Wide enough for every column (the role column shows from 1280px).
		Object.defineProperty(window, 'innerWidth', {
			configurable: true,
			value: 1440,
		});
		currentLanguage = 'en';
		vi.clearAllMocks();
		mocks.search = {};
		mocks.tenantId = '11111111-1111-1111-1111-111111111111';
		mocks.shouldLogoutForFailure.mockReturnValue(false);
		mocks.invalidateQueries.mockResolvedValue(undefined);
		mocks.inviteHostIsOpen = false;
		mocks.inviteHostOnOpenChange = vi.fn<(isOpen: boolean) => void>();
		mocks.inviteHostOnInvited = vi.fn<() => void>();
		mocks.useRevokeStaffTenantInvitationMutation.mockReturnValue(
			stubHookResult<typeof useRevokeStaffTenantInvitationMutation>({
				mutateAsync: vi
					.fn<
						ReturnType<
							typeof useRevokeStaffTenantInvitationMutation
						>['mutateAsync']
					>()
					.mockResolvedValue({}),
				isPending: false,
			}),
		);
		mocks.toStaffTenantDetails.mockReturnValue({
			id: '11111111-1111-1111-1111-111111111111',
			name: 'Acme Corporation',
			code: 'ACME',
			status: 'Active',
			usersCount: 12,
			maxUsers: 50,
			ownersCount: 0,
			pendingInvitationsCount: 3,
			expiringSoonInvitationsCount: 0,
			rolesCount: 0,
			logoUrl: null,
			legalName: null,
			description: null,
			websiteUrl: null,
			billingEmail: null,
			supportEmail: null,
			defaultLocale: null,
			timezone: null,
			notes: null,
			lastActivityAt: null,
			createdAt: new Date('2026-07-01T09:00:00Z'),
			updatedAt: new Date('2026-07-02T10:00:00Z'),
		});
		mocks.useStaffTenantDetailsQuery.mockReturnValue(
			stubHookResult<typeof useStaffTenantDetailsQuery>(
				buildQueryResult({
					data: {
						tenantId: '11111111-1111-1111-1111-111111111111',
					},
				}),
			),
		);
		mocks.toStaffTenantInvitationRows.mockReturnValue([
			buildInvitationRow({
				id: 'invite-1',
				email: 'alex@example.com',
				status: 'Pending',
				scope: 'Tenant',
				roleName: 'Approvers',
				invitedByName: 'Taylor Smith',
				acceptedAt: null,
				createdAt: new Date('2026-07-01T09:00:00Z'),
				expiresAt: new Date('2026-07-07T09:00:00Z'),
			}),
		]);
		mocks.useStaffTenantInvitationsQuery.mockReturnValue(
			stubHookResult<typeof useStaffTenantInvitationsQuery>(
				buildQueryResult({
					data: {
						data: [
							{
								id: 'invite-1',
								email: 'alex@example.com',
								status: 'Pending',
							},
						],
						nextCursor: null,
					},
				}),
			),
		);
	});

	afterEach(() => {
		cleanup();
		Object.defineProperty(window, 'innerWidth', {
			configurable: true,
			value: 1024,
		});
	});

	test('renders the shared tenant shell with invitations active and the default list query state', () => {
		renderRouteComponent(Route);

		expect(screen.getByTestId('staff-tenant-invitations-page')).toBeTruthy();
		expect(screen.getByText('Acme Corporation')).toBeTruthy();
		expect(
			screen.getByRole('tab', { name: 'Invitations', selected: true }),
		).toBeTruthy();
		expect(screen.getByRole('heading', { name: /^Invitations/ })).toBeTruthy();
		expect(
			screen.getByRole('tab', { name: 'Basics' }).getAttribute('href'),
		).toBe('/staff/tenants/11111111-1111-1111-1111-111111111111');
		expect(
			screen.getByRole('tab', { name: 'Roles' }).getAttribute('href'),
		).toBe('/staff/tenants/11111111-1111-1111-1111-111111111111/roles');
		expect(
			screen.getByRole('tab', { name: 'Users' }).getAttribute('href'),
		).toBe('/staff/tenants/11111111-1111-1111-1111-111111111111/users');
		expect(screen.getByRole('button', { name: 'Invite people' })).toBeTruthy();
		expect(screen.getByText('alex@example.com')).toBeTruthy();
		expect(screen.getAllByText('Approvers').length).toBeGreaterThan(0);
		expect(screen.getByText('Taylor Smith')).toBeTruthy();
		expect(screen.getAllByText('Pending').length).toBeGreaterThan(0);
		expect(mocks.useStaffTenantInvitationsQuery).toHaveBeenCalledWith(
			{
				tenantId: '11111111-1111-1111-1111-111111111111',
				q: undefined,
				status: undefined,
				sortId: 'created_at',
				sortOrder: 'desc',
				cursor: undefined,
				size: 100,
			},
			{ enabled: true },
		);
	});

	test('invite people button opens the same-route drawer and keeps current invitation filters', () => {
		mocks.search = { q: 'sam', status: 'pending' };
		renderRouteComponent(Route);

		fireEvent.click(screen.getByRole('button', { name: 'Invite people' }));

		expect(mocks.navigate).toHaveBeenCalledWith(
			expect.objectContaining({
				search: expect.objectContaining({
					invite: 1,
					q: 'sam',
					status: 'pending',
				}),
				replace: true,
			}),
		);
	});

	test('a read-only viewer is offered neither the invite button nor a revoke action', () => {
		mocks.viewer = 'readOnly';
		renderRouteComponent(Route);

		expect(screen.queryByRole('button', { name: 'Invite people' })).toBeNull();
		expect(
			screen.queryByTestId(/^staff-tenant-invitation-actions-/),
		).toBeNull();
	});

	test('shows the honest pending-invitations count next to the tab title, labelled as pending', () => {
		renderRouteComponent(Route);

		const title = screen.getByRole('heading', { name: /^Invitations/ });
		expect(title.textContent).toContain('3 pending');
	});

	test('renders the first invitation role whole with a +N overflow affordance', () => {
		mocks.toStaffTenantInvitationRows.mockReturnValue([
			buildInvitationRow({
				id: 'invite-many-roles',
				email: 'roles@example.com',
				status: 'Pending',
				scope: 'Tenant',
				roleName: 'Legacy role',
				roles: [
					{
						id: 'role-1',
						name: 'Authors',
						isFullAccess: false,
						isDefault: false,
					},
					{
						id: 'role-2',
						name: 'Reviewers',
						isFullAccess: false,
						isDefault: false,
					},
					{
						id: 'role-3',
						name: 'Publishers',
						isFullAccess: false,
						isDefault: false,
					},
				],
				invitedByName: 'Taylor Smith',
				acceptedAt: null,
				createdAt: new Date('2026-07-01T09:00:00Z'),
				expiresAt: new Date('2026-07-07T09:00:00Z'),
			}),
		]);

		renderRouteComponent(Route);

		expect(screen.getAllByText('Authors').length).toBeGreaterThan(0);
		expect(screen.queryByText('Reviewers')).toBeNull();
		expect(screen.getAllByText('+2')[0]?.getAttribute('title')).toBe(
			'Reviewers, Publishers',
		);
		expect(screen.queryByText('Legacy role')).toBeNull();
	});

	test('renders the invite CTA in the empty state when there are no invitations', () => {
		mocks.toStaffTenantInvitationRows.mockReturnValue([]);
		mocks.useStaffTenantInvitationsQuery.mockReturnValue(
			stubHookResult<typeof useStaffTenantInvitationsQuery>(
				buildQueryResult({
					data: {
						data: [],
						nextCursor: null,
					},
				}),
			),
		);

		renderRouteComponent(Route);

		expect(
			screen.getByTestId('staff-tenant-invitations-table-empty'),
		).toBeTruthy();
		expect(screen.getByText('No pending invitations')).toBeTruthy();
		expect(
			screen
				.getAllByRole('button', { name: 'Invite people' })
				.some(
					(button) => (button.textContent?.trim() ?? '') === 'Invite people',
				),
		).toBe(true);
	});

	test('opens with query filters intact when arriving via deep-link invite state', () => {
		mocks.search = {
			invite: 1,
			q: 'sam',
			status: 'pending',
		};
		renderRouteComponent(Route);

		expect(screen.getByTestId('staff-tenant-invitations-page')).toBeTruthy();
		expect(screen.getByTestId('invite-drawer-open')).toBeTruthy();
		expect(screen.getByRole('button', { name: 'Invite people' })).toBeTruthy();
	});

	test('closing the invite drawer from Invitations removes only invite and preserves list state', () => {
		mocks.search = {
			invite: 1,
			q: 'sam',
			status: 'pending',
		};
		renderRouteComponent(Route);

		mocks.navigate.mockClear();
		mocks.inviteHostOnOpenChange(false);

		expect(mocks.navigate).toHaveBeenCalledWith(
			expect.objectContaining({
				search: expect.objectContaining({
					invite: undefined,
					q: 'sam',
					status: 'pending',
				}),
				replace: true,
			}),
		);
	});

	test('does not render created/accepted columns not in the approved column list', () => {
		renderRouteComponent(Route);

		expect(screen.queryByText('Created')).toBeNull();
		expect(screen.queryByText('Accepted')).toBeNull();
	});

	test('shows a revoke action only for pending invitations', async () => {
		mocks.toStaffTenantInvitationRows.mockReturnValue([
			buildInvitationRow({
				id: 'invite-pending',
				email: 'pending@example.com',
				status: 'Pending',
				scope: 'Tenant',
				roleName: 'Approvers',
				invitedByName: 'Taylor Smith',
				acceptedAt: null,
				createdAt: new Date('2026-07-01T09:00:00Z'),
				expiresAt: new Date('2026-07-07T09:00:00Z'),
			}),
			buildInvitationRow({
				id: 'invite-accepted',
				email: 'accepted@example.com',
				status: 'Accepted',
				scope: 'Tenant',
				roleName: 'Approvers',
				invitedByName: 'Taylor Smith',
				acceptedAt: new Date('2026-07-02T09:00:00Z'),
				createdAt: new Date('2026-07-01T09:00:00Z'),
				expiresAt: new Date('2026-07-07T09:00:00Z'),
			}),
		]);

		renderRouteComponent(Route);

		expect(
			screen.getAllByRole('button', { name: /^Actions for/ }),
		).toHaveLength(1);
		expect(screen.getByText('accepted@example.com')).toBeTruthy();
	});

	test('revokes a pending invitation with one central success toast and no status banner', async () => {
		const revoke = vi
			.fn<() => Promise<object>>()
			.mockImplementation(async () => {
				await mocks.displayMutationFeedback({ kind: 'success' });
				return {};
			});
		mocks.useRevokeStaffTenantInvitationMutation.mockReturnValue(
			stubHookResult<typeof useRevokeStaffTenantInvitationMutation>({
				mutateAsync: revoke,
				isPending: false,
			}),
		);

		renderRouteComponent(Route);
		fireEvent.click(screen.getByRole('button', { name: /^Actions for/ }));
		fireEvent.click(await screen.findByRole('menuitem', { name: 'Revoke' }));

		await waitFor(() =>
			expect(screen.getByText('Revoke invitation')).toBeTruthy(),
		);
		fireEvent.click(
			screen.getAllByRole('button', { name: 'Revoke' }).slice(-1)[0],
		);

		await waitFor(() =>
			expect(revoke).toHaveBeenCalledWith({
				tenantId: '11111111-1111-1111-1111-111111111111',
				invitationId: 'invite-1',
			}),
		);
		await waitFor(() =>
			expect(mocks.invalidateAllStaffTenantScopes).toHaveBeenCalled(),
		);
		expect(mocks.displayMutationFeedback).toHaveBeenCalledTimes(1);
		expect(screen.queryByText('Invitation revoked.')).toBeNull();
	});

	test('uses one central error toast for an ordinary revoke failure', async () => {
		const failure = {
			status: 403,
			responseStatusCode: 403,
			title: 'Forbidden',
			detail: 'Forbidden',
		};
		const revoke = vi
			.fn<() => Promise<object>>()
			.mockImplementation(async () => {
				await mocks.displayMutationFeedback({ kind: 'error' });
				throw failure;
			});
		mocks.useRevokeStaffTenantInvitationMutation.mockReturnValue(
			stubHookResult<typeof useRevokeStaffTenantInvitationMutation>({
				mutateAsync: revoke,
				isPending: false,
			}),
		);

		renderRouteComponent(Route);
		fireEvent.click(screen.getByRole('button', { name: /^Actions for/ }));
		fireEvent.click(await screen.findByRole('menuitem', { name: 'Revoke' }));

		await waitFor(() =>
			expect(screen.getByText('Revoke invitation')).toBeTruthy(),
		);
		fireEvent.click(
			screen.getAllByRole('button', { name: 'Revoke' }).slice(-1)[0],
		);

		await waitFor(() => expect(revoke).toHaveBeenCalledTimes(1));
		expect(mocks.displayMutationFeedback).toHaveBeenCalledTimes(1);
		expect(screen.queryByText('Forbidden')).toBeNull();
		expect(screen.queryByTestId('logout-redirect')).toBeNull();
	});

	test('redirects to logout for a revoke 401 failure', async () => {
		const revoke = vi
			.fn<
				ReturnType<typeof useRevokeStaffTenantInvitationMutation>['mutateAsync']
			>()
			.mockRejectedValue({
				status: 401,
				responseStatusCode: 401,
				title: 'Unauthorized',
				detail: 'Unauthorized',
			});
		mocks.shouldLogoutForFailure.mockReturnValue(true);
		mocks.useRevokeStaffTenantInvitationMutation.mockReturnValue(
			stubHookResult<typeof useRevokeStaffTenantInvitationMutation>({
				mutateAsync: revoke,
				isPending: false,
			}),
		);

		renderRouteComponent(Route);
		fireEvent.click(screen.getByRole('button', { name: /^Actions for/ }));
		fireEvent.click(await screen.findByRole('menuitem', { name: 'Revoke' }));

		await waitFor(() =>
			expect(screen.getByText('Revoke invitation')).toBeTruthy(),
		);
		fireEvent.click(
			screen.getAllByRole('button', { name: 'Revoke' }).slice(-1)[0],
		);

		await waitFor(() => expect(revoke).toHaveBeenCalledTimes(1));
		await waitFor(() =>
			expect(screen.getByTestId('logout-redirect')).toBeTruthy(),
		);
		expect(mocks.displayMutationFeedback).not.toHaveBeenCalled();
	});

	test('a debounced search commit does not revert a status filter chosen within the debounce window (F1, deterministic timers)', async () => {
		vi.useFakeTimers();
		try {
			const Component = routeComponent(Route);
			const renderResult = render(<Component />);

			fireEvent.change(
				screen.getByTestId('staff-tenant-invitations-table-search'),
				{ target: { value: 'an' } },
			);

			// Simulate choosing a status filter within the 300ms debounce
			// window: the route re-renders with the new URL search state, same
			// as a real navigation would, before the debounced commit fires.
			mocks.search = { status: 'pending' };
			renderResult.rerender(<Component />);

			// Deterministic (W6-FLAKE #827): step PAST the debounce instead of
			// a real-time sleep.
			await vi.advanceTimersByTimeAsync(301);

			const lastCall = mocks.navigate.mock.calls.at(-1)?.[0] as {
				search?: Record<string, unknown>;
			};
			expect(lastCall?.search).toMatchObject({ status: 'pending', q: 'an' });
		} finally {
			vi.useRealTimers();
		}
	});

	test('a debounced search commit does not revert a status filter cleared within the debounce window (r3-F1, deterministic timers)', async () => {
		vi.useFakeTimers();
		try {
			mocks.search = { status: 'pending' };
			const Component = routeComponent(Route);
			const renderResult = render(<Component />);

			fireEvent.change(
				screen.getByTestId('staff-tenant-invitations-table-search'),
				{ target: { value: 'an' } },
			);

			// Simulate clearing the status filter within the 300ms debounce
			// window. canonicalized parsing stores explicit `status: undefined`
			// so the rerendered route search keeps the canonical key shape.
			mocks.search = {};
			renderResult.rerender(<Component />);

			// Deterministic (W6-FLAKE #827): see the F1 test above.
			await vi.advanceTimersByTimeAsync(301);

			const lastCall = mocks.navigate.mock.calls.at(-1)?.[0] as {
				search?: Record<string, unknown>;
			};
			expect(
				Object.prototype.hasOwnProperty.call(lastCall?.search, 'status'),
			).toBe(true);
			expect(lastCall?.search?.status).toBeUndefined();
			expect(lastCall?.search).toMatchObject({ q: 'an' });
		} finally {
			vi.useRealTimers();
		}
	});

	test('renders default status control when handed an already-canonicalized search (URL-level proof: deep-link-canonicalization.test.tsx)', () => {
		const canonicalSearch = routeValidateSearch(Route)({ status: 'bogus' });

		expect(
			Object.prototype.hasOwnProperty.call(canonicalSearch, 'status'),
		).toBe(true);
		expect(canonicalSearch.status).toBeUndefined();

		mocks.search = canonicalSearch;
		renderRouteComponent(Route);

		expect(
			screen.getByRole('button', { name: /All statuses/ }).textContent,
		).toContain('All statuses');
		expect(mocks.useStaffTenantInvitationsQuery).toHaveBeenCalledWith(
			expect.objectContaining({
				tenantId: '11111111-1111-1111-1111-111111111111',
				status: undefined,
			}),
			{ enabled: true },
		);
	});

	test('renders the no-match state when search is active and no rows match', () => {
		mocks.search = { q: 'alex', status: 'pending,accepted' };
		mocks.toStaffTenantInvitationRows.mockReturnValue([]);
		mocks.useStaffTenantInvitationsQuery.mockReturnValue(
			stubHookResult<typeof useStaffTenantInvitationsQuery>(
				buildQueryResult({
					data: {
						data: [],
						nextCursor: null,
					},
				}),
			),
		);

		renderRouteComponent(Route);

		expect(
			screen.getByTestId('staff-tenant-invitations-table-no-match'),
		).toBeTruthy();
		expect(screen.getByText('list-no-match-both')).toBeTruthy();
		expect(mocks.useStaffTenantInvitationsQuery).toHaveBeenCalledWith(
			expect.objectContaining({
				q: 'alex',
				status: 'pending,accepted',
			}),
			{ enabled: true },
		);
	});

	test('renders the not-found view without logging out for a malformed id', () => {
		mocks.useStaffTenantDetailsQuery.mockReturnValue(
			stubHookResult<typeof useStaffTenantDetailsQuery>(
				buildQueryResult({
					error: {
						status: 400,
						responseStatusCode: 400,
						title: 'Bad Request',
						detail: 'Invalid tenantId',
						translationKey: 'malformed-id',
					},
					isError: true,
				}),
			),
		);

		renderRouteComponent(Route);

		expect(screen.getByTestId('staff-tenant-details-not-found')).toBeTruthy();
		expect(screen.queryByTestId('logout-redirect')).toBeNull();
	});

	test('renders forbidden without logging out for 403 failures', () => {
		mocks.useStaffTenantDetailsQuery.mockReturnValue(
			stubHookResult<typeof useStaffTenantDetailsQuery>(
				buildQueryResult({
					error: {
						status: 403,
						responseStatusCode: 403,
						title: 'Forbidden',
						detail: 'Forbidden',
					},
					isError: true,
				}),
			),
		);

		renderRouteComponent(Route);

		expect(screen.getByTestId('forbidden-view')).toBeTruthy();
		expect(screen.queryByTestId('logout-redirect')).toBeNull();
	});

	test('renders a local not found view without logging out for 404 failures', () => {
		mocks.useStaffTenantDetailsQuery.mockReturnValue(
			stubHookResult<typeof useStaffTenantDetailsQuery>(
				buildQueryResult({
					error: {
						status: 404,
						responseStatusCode: 404,
						title: 'Not Found',
						detail: 'Missing tenant',
					},
					isError: true,
				}),
			),
		);

		renderRouteComponent(Route);

		expect(screen.getByTestId('staff-tenant-details-not-found')).toBeTruthy();
		expect(screen.queryByTestId('logout-redirect')).toBeNull();
	});

	test('renders the table error state without logging out for ordinary problem failures', () => {
		mocks.toStaffTenantInvitationRows.mockReturnValue([]);
		mocks.useStaffTenantInvitationsQuery.mockReturnValue(
			stubHookResult<typeof useStaffTenantInvitationsQuery>(
				buildQueryResult({
					error: {
						status: 500,
						responseStatusCode: 500,
						title: 'Server Error',
						detail: 'Unexpected failure',
					},
					isError: true,
				}),
			),
		);

		renderRouteComponent(Route);

		expect(
			screen.getByTestId('staff-tenant-invitations-table-error'),
		).toBeTruthy();
		expect(screen.queryByTestId('logout-redirect')).toBeNull();
	});

	test('redirects to logout only when the invitations query returns a 401 auth failure', () => {
		mocks.useStaffTenantInvitationsQuery.mockReturnValue(
			stubHookResult<typeof useStaffTenantInvitationsQuery>(
				buildQueryResult({
					error: {
						status: 401,
						responseStatusCode: 401,
						title: 'Unauthorized',
						detail: 'Session expired',
					},
					isError: true,
				}),
			),
		);
		mocks.shouldLogoutForFailure.mockReturnValue(true);

		renderRouteComponent(Route);

		expect(screen.getByTestId('logout-redirect')).toBeTruthy();
	});

	test('debounced search preserves status, sorting, size, and drawer state (deterministic timers)', async () => {
		vi.useFakeTimers();
		try {
			mocks.search = {
				status: 'pending',
				sort_id: 'email',
				sort_order: 'asc',
				size: 25,
				invite: 1,
			};
			renderRouteComponent(Route);

			fireEvent.change(
				screen.getByTestId('staff-tenant-invitations-table-search'),
				{ target: { value: 'sam' } },
			);
			// Deterministic (W6-FLAKE #827): step PAST the debounce instead of
			// a real-time sleep.
			await vi.advanceTimersByTimeAsync(301);

			const searchNavigation = mocks.navigate.mock.calls.at(-1)?.[0] as {
				search: Record<string, unknown>;
			};
			expect(searchNavigation.search).toMatchObject({
				q: 'sam',
				status: 'pending',
				sort_id: 'email',
				sort_order: 'asc',
				size: 25,
				invite: 1,
			});
		} finally {
			vi.useRealTimers();
		}
	});

	test('status changes preserve other URL state while resetting cursor', async () => {
		mocks.search = {
			q: 'sam',
			status: 'pending',
			sort_id: 'email',
			sort_order: 'asc',
			cursor: 'invite-cursor',
			size: 25,
			invite: 1,
		};
		renderRouteComponent(Route);

		fireEvent.click(
			screen.getByTestId('staff-tenant-invitations-status-filter-trigger'),
		);
		fireEvent.click(
			await screen.findByTestId(
				'staff-tenant-invitations-status-filter-accepted',
			),
		);

		const statusNavigation = mocks.navigate.mock.calls.at(-1)?.[0] as {
			search: Record<string, unknown>;
		};
		expect(statusNavigation.search).toMatchObject({
			q: 'sam',
			status: 'pending,accepted',
			sort_id: 'email',
			sort_order: 'asc',
			size: 25,
			invite: 1,
		});
		expect(statusNavigation.search.cursor).toBeUndefined();
	});

	// #838: row selection on this table. Nested so the shared route-level
	// beforeEach above (query/tenant/revoke mocks) applies to these too;
	// the local beforeEach only swaps in two visible rows.
	describe('row selection (#838)', () => {
		const mediumDateTime = (value: Date | null): string =>
			value?.toLocaleString('en', {
				dateStyle: 'medium',
				timeStyle: 'short',
			}) ?? '';

		const twoInvitationRows = () => [
			buildInvitationRow({
				id: 'invite-1',
				email: 'alex@example.com',
				status: 'Pending',
				scope: 'Tenant',
				roleName: 'Approvers',
				invitedByName: 'Taylor Smith',
				acceptedAt: null,
				createdAt: new Date('2026-07-01T09:00:00Z'),
				expiresAt: new Date('2026-07-07T09:00:00Z'),
			}),
			buildInvitationRow({
				id: 'invite-2',
				email: 'sam@example.com',
				status: 'Pending',
				scope: 'Tenant',
				roleName: null,
				invitedByName: 'Taylor Smith',
				acceptedAt: null,
				createdAt: new Date('2026-07-01T10:00:00Z'),
				expiresAt: new Date('2026-07-08T09:00:00Z'),
			}),
		];

		beforeEach(() => {
			mocks.toStaffTenantInvitationRows.mockReturnValue(twoInvitationRows());
		});

		test('renders a labelled checkbox column when rows are present', () => {
			renderRouteComponent(Route);

			expect(
				screen.getByRole('checkbox', { name: 'Select all rows' }),
			).toBeTruthy();
			expect(screen.getByLabelText('Select alex@example.com')).toBeTruthy();
			expect(screen.getByLabelText('Select sam@example.com')).toBeTruthy();
		});

		test('selecting one row reports the count and offers the export action; deselecting clears it', async () => {
			renderRouteComponent(Route);

			fireEvent.click(screen.getByLabelText('Select alex@example.com'));

			expect(await screen.findByTestId('floating-selection-bar')).toBeTruthy();
			expect(screen.getByText('1 selected')).toBeTruthy();
			expect(
				screen.getByRole('button', { name: 'Export selected' }),
			).toBeTruthy();

			fireEvent.click(screen.getByLabelText('Select alex@example.com'));

			await waitFor(() =>
				expect(screen.queryByTestId('floating-selection-bar')).toBeNull(),
			);
		});

		test('select all rows selects every visible invitation and clear empties the selection', async () => {
			renderRouteComponent(Route);

			fireEvent.click(
				screen.getByRole('checkbox', { name: 'Select all rows' }),
			);

			expect(await screen.findByText('2 selected')).toBeTruthy();
			// Base UI Checkbox renders a button carrying aria-checked.
			expect(
				screen
					.getByLabelText('Select alex@example.com')
					.getAttribute('aria-checked'),
			).toBe('true');
			expect(
				screen
					.getByLabelText('Select sam@example.com')
					.getAttribute('aria-checked'),
			).toBe('true');

			fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }));

			await waitFor(() => expect(screen.queryByText('2 selected')).toBeNull());
			expect(
				screen
					.getByLabelText('Select alex@example.com')
					.getAttribute('aria-checked'),
			).toBe('false');
		});

		test('prunes the selection when filtering leaves no visible rows', async () => {
			const Component = routeComponent(Route);
			const renderResult = render(<Component />);

			fireEvent.click(screen.getByLabelText('Select alex@example.com'));
			expect(await screen.findByText('1 selected')).toBeTruthy();

			// Same shape as a real navigation: the status filter narrows the list
			// query to zero rows on the rerendered route.
			mocks.toStaffTenantInvitationRows.mockReturnValue([]);
			renderResult.rerender(<Component />);

			await waitFor(() =>
				expect(screen.queryByTestId('floating-selection-bar')).toBeNull(),
			);
		});

		test('exports only the selected rows with email, access, invited by, status, created at, and expiry', async () => {
			renderRouteComponent(Route);

			fireEvent.click(screen.getByLabelText('Select sam@example.com'));
			fireEvent.click(
				await screen.findByRole('button', { name: 'Export selected' }),
			);

			expect(mocks.downloadFile).toHaveBeenCalledOnce();
			const [download] = mocks.downloadFile.mock.calls[0] as [
				{ data: unknown; fileName: string; mimeType: string },
			];
			expect(download.fileName).toBe('staff-tenant-invitations-2026-07-12.csv');
			expect(download.mimeType).toBe('text/csv;charset=utf-8');

			const lines = String(download.data).split('\r\n');
			expect(lines[0]).toBe(
				'Invitee,Role,Invited by,Status,Created at,Expires',
			);
			expect(lines).toHaveLength(2);
			expect(lines[1]).toBe(
				[
					'sam@example.com',
					'',
					'Taylor Smith',
					'Pending',
					'"' + mediumDateTime(twoInvitationRows()[1].createdAt) + '"',
					'"' + mediumDateTime(twoInvitationRows()[1].expiresAt) + '"',
				].join(','),
			);
		});
	});
});

describe('createColumns column widths', () => {
	test('uses the email-hashed avatar palette for the invitation mail tile', () => {
		const columns = createColumns({
			locale: 'en',
			t: (key: string) => key,
			isRevokePending: false,
			onRevoke: () => undefined,
			mayRevoke: isStaffTenantInvitationRevocable,
		});
		const emailColumn = columns.find((column) => column.id === 'email');
		const cellRenderer = emailColumn?.cell as (props: {
			row: {
				original: {
					email: string;
				};
			};
		}) => JSX.Element;
		const { container } = render(
			cellRenderer({
				row: {
					original: {
						email: 'person@example.com',
					},
				},
			}),
		);
		const mailTile = container.querySelector('[aria-hidden="true"]');

		expect(mailTile?.className).toContain('publy-avatar-initials');
		expect(mailTile?.className).not.toContain('bg-muted');
		expect(mailTile?.className).not.toContain('text-muted-foreground');
		expect(mailTile?.getAttribute('data-palette')).toBe('5');
	});

	test('applies a fixed width to every column except the fluid email column', () => {
		const columns = createColumns({
			locale: 'en',
			t: (key: string) => key,
			isRevokePending: false,
			onRevoke: () => undefined,
			mayRevoke: isStaffTenantInvitationRevocable,
		});

		const widthById = Object.fromEntries(
			columns.map((column) => [column.id, column.meta?.width]),
		);

		expect(widthById).toEqual({
			email: 'fluid',
			role_name: 200,
			invited_by: 150,
			expires_at: 176,
			status: 128,
			actions: 40,
		});
	});

	test('hides secondary metadata columns below their breakpoints (role 1280px, invited_by 1366px), keeping email/status/actions', () => {
		const columns = createColumns({
			locale: 'en',
			t: (key: string) => key,
			isRevokePending: false,
			onRevoke: () => undefined,
			mayRevoke: isStaffTenantInvitationRevocable,
		});
		const hideBelowById = Object.fromEntries(
			columns.map((column) => [column.id, column.meta?.hideBelow]),
		);

		expect(hideBelowById).toEqual({
			email: undefined,
			// Secondary columns leave first, so the invitee keeps its room.
			role_name: 1280,
			invited_by: 1366,
			expires_at: 1024,
			status: undefined,
			actions: undefined,
		});
	});
});

describe('isInvitationExpiringSoon', () => {
	const now = new Date('2026-07-01T00:00:00Z');

	test('is true when expiry is within 48 hours in the future', () => {
		expect(
			isInvitationExpiringSoon(new Date('2026-07-02T12:00:00Z'), now),
		).toBe(true);
	});

	test('is false when expiry is more than 48 hours away', () => {
		expect(
			isInvitationExpiringSoon(new Date('2026-07-10T00:00:00Z'), now),
		).toBe(false);
	});

	test('is false when already expired', () => {
		expect(
			isInvitationExpiringSoon(new Date('2026-06-30T00:00:00Z'), now),
		).toBe(false);
	});

	test('is false for a null expiry', () => {
		expect(isInvitationExpiringSoon(null, now)).toBe(false);
	});
});
