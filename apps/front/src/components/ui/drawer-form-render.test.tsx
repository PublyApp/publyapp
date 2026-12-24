/**
 * @vitest-environment jsdom
 *
 * Drawer surface flex chain guard (#990): renders every inventoried REAL
 * drawer against the real drawer components and checks the parent chain, and
 * pins the inventory against the scanner. The scanner, fixtures and helpers
 * live in drawer-form-guard-support.ts; the other slices of the guard are the
 * drawer-form-*.test.tsx files.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render as renderUnwrapped, screen } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { Form } from '~/components/field/form';
import type { invalidateTenantPosts, savePost } from '~/lib/query/tenant-posts';
import type { invalidateTenantPublications } from '~/lib/query/tenant-publications';

import {
	DRAWER_FORM_CALL_SITES,
	type DrawerFormCallSiteId,
} from '../../../e2e/helpers/drawer-form-call-sites';
import {
	FORM_LESS_DRAWER_SURFACE_FILES,
	registerDrawerGuardLifecycle,
	removeSeededGuardFixtures,
	scanDrawerSurfaces,
} from './__tests__/drawer-form-guard-support';

// The kit's hooks call the real useQueryClient, so every drawer renders under
// a real client; nothing here fetches (the queries are mocked or disabled).
const render = (ui: ReactNode) =>
	renderUnwrapped(
		createElement(QueryClientProvider, { client: new QueryClient() }, ui),
	);

// The invite drawer blocks navigation while dirty and sends through a tenant
// mutation; the guard only measures its drawer geometry.
vi.mock('@tanstack/react-router', async (importOriginal) => ({
	...(await importOriginal<object>()),
	useBlocker: () => ({ status: 'idle' }),
}));

vi.mock('~/lib/query/tenant-members', () => ({
	INVITE_EMAIL_FAILURE_KEYS: [],
	useTenantInviteMutation: () => ({
		mutateAsync: vi.fn<() => Promise<void>>(),
		isPending: false,
	}),
}));

vi.mock('~/lib/query/tenant-projects', () => ({
	useTenantProjectsQuery: () => ({ data: undefined, isPending: true }),
	toTenantProjectItems: () => [],
}));

// The Bluesky drawer reads its mutations through the social slice; the guard
// only measures drawer geometry, so the hooks resolve as inert stubs.
vi.mock('~/lib/query/social-accounts', async (importOriginal) => ({
	...(await importOriginal<object>()),
	useConnectSocialAccountMutation: () => ({
		mutateAsync: vi.fn<() => Promise<void>>(),
		isPending: false,
	}),
	useReconnectSocialAccountMutation: () => ({
		mutateAsync: vi.fn<() => Promise<void>>(),
		isPending: false,
	}),
	useSetSocialAccountVisibilityMutation: () => ({
		mutateAsync: vi.fn<() => Promise<void>>(),
		isPending: false,
	}),
}));

vi.mock('~/lib/query/tenant-posts', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/query/tenant-posts')>();

	return {
		...actual,
		savePost: vi.fn<typeof savePost>(),
		invalidateTenantPosts: vi.fn<typeof invalidateTenantPosts>(),
	};
});

// The creation drawer now embeds the Publish-on block (D2 Task 8). This guard
// renders the drawer's flex chain only, so every query hook the block pulls in
// is mocked to its pending/no-permission shape: can -> false keeps
// PublishOnBlock at `return null` and leaves the asserted DOM untouched.
vi.mock('~/lib/permissions/use-permissions', () => ({
	usePermissions: () => ({ status: 'ready', can: () => false }),
}));

vi.mock('~/lib/query/tenant-publications', () => ({
	tenantPublicationsApi: { publishNow: {}, schedule: {} },
	invalidateTenantPublications: vi.fn<typeof invalidateTenantPublications>(),
}));

vi.mock('~/lib/query/tenant-publish-targets', () => ({
	tenantPublishTargetsApi: {
		publishTargets: { useQuery: () => ({ data: undefined }) },
	},
	toTenantPublishTargets: () => [],
	toAttachLimits: () => null,
}));

vi.mock('~/lib/query/tenants-for-picker', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/query/tenants-for-picker')>();
	return { ...actual, useResolvedWorkspaceTenantId: () => null };
});

vi.mock('~/lib/query/staff-global-tenant-users', async (importOriginal) => {
	const actual =
		await importOriginal<
			typeof import('~/lib/query/staff-global-tenant-users')
		>();

	return {
		...actual,
		useGlobalTenantUsersPickerQuery: () => ({
			data: undefined,
			isPending: true,
		}),
		useLinkGlobalTenantUserCompaniesMutation: () => ({
			isPending: false,
			mutate: vi.fn<() => void>(),
			mutateAsync: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
		}),
	};
});

// The member drawers' mutations and role picker are pinned in their own suites.
vi.mock('~/lib/query/tenant-members', () => ({
	useTenantInviteMutation: () => ({
		mutateAsync: () => Promise.resolve(undefined),
		isPending: false,
	}),
	useTenantChangeRolesMutation: () => ({
		mutateAsync: () => Promise.resolve(undefined),
		isPending: false,
	}),
}));

vi.mock('../../routes/authed/tenant/settings/_member-roles-field', () => ({
	MemberRolesField: () => null,
}));

vi.mock('~/components/ui/button', () => ({
	Button: ({
		children,
		type,
		onClick,
		disabled,
		loading,
		...props
	}: {
		children: ReactNode;
		type?: 'button' | 'submit' | 'reset';
		onClick?: () => void;
		disabled?: boolean;
		loading?: boolean;
	}) =>
		createElement(
			'button',
			{
				type: type ?? 'button',
				onClick,
				disabled: disabled || loading,
				'aria-busy': loading || undefined,
				...props,
			},
			children,
		),
}));

vi.mock('~/components/field', () => ({
	Field: {
		Text: () => null,
		Textarea: () => null,
		Select: () => null,
		Email: () => null,
	},
}));

vi.mock('~/components/ui/icon-color-picker', () => ({
	IconColorPicker: () => null,
}));

vi.mock('~/components/ui/confirm-dialog', () => ({
	ConfirmDialog: () => null,
}));

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	displayLocalMutationFailure: () => Promise.resolve(),
	toastLocalMutationResult: { success: () => undefined },
}));

vi.mock('@org/shared-ts/lib/should-logout-for-failure', () => ({
	shouldLogoutForFailure: () => false,
}));

vi.mock('~/lib/query/staff-tenants', () => ({
	// `staff-tenant-roles` builds its prefix on `staffTenantsApi.getKey()`;
	// this suite never runs a route loader.
	staffTenantsApi: { getKey: () => ['staff', 'staff-tenants'] },
	invalidateAllStaffTenantScopes: () => Promise.resolve(),
}));

vi.mock('~/lib/query/staff-roles', () => ({
	invalidateStaffRoles: () => Promise.resolve(),
	useUpdateStaffRoleMutation: () => ({
		mutateAsync: () => Promise.resolve(undefined),
		isPending: false,
	}),
}));

vi.mock('~/lib/query/staff-tenant-roles', async () => {
	const actual = await vi.importActual<
		typeof import('~/lib/query/staff-tenant-roles')
	>('~/lib/query/staff-tenant-roles');

	return {
		...actual,
		useStaffTenantPermissionCatalogQuery: () => ({
			data: { additionalData: {} },
			isPending: false,
			isError: false,
			error: null,
		}),
		useCreateStaffTenantRoleMutation: () => ({
			mutateAsync: () => Promise.resolve({ role: { id: 'role-1' } }),
			isPending: false,
		}),
		useUpdateStaffTenantRoleMutation: () => ({
			mutateAsync: () => Promise.resolve(undefined),
			isPending: false,
		}),
	};
});

vi.mock('~/lib/query/staff-tenant-users', () => ({
	useBulkInviteTenantUsersMutation: () => ({
		mutateAsync: () => Promise.resolve(undefined),
		isPending: false,
	}),
	toStaffTenantInvitationBulkCreateSummary: (result: unknown) => result,
}));

vi.mock('~/lib/query/staff-users', () => ({
	useUpdateStaffUserEmailMutation: () => ({
		mutateAsync: () => Promise.resolve(undefined),
		isPending: false,
	}),
	invalidateStaffUsers: () => Promise.resolve(),
}));

vi.mock(
	'../../routes/authed/staff/tenants/$tenantId/_invite-role-select',
	() => ({
		InviteRoleSelect: () => null,
	}),
);

import { StaffRoleEditDetailsDrawer } from '../../routes/authed/staff/roles/$roleId/_role-edit-details-drawer';
import { ChangeStaffUserEmailDialog } from '../../routes/authed/staff/staff-users/_change-email-dialog';
import { LinkCompaniesDrawerHost } from '../../routes/authed/staff/tenant-users/$userId-organizations-drawer';
import { InviteTenantUserDrawer } from '../../routes/authed/staff/tenants/$tenantId/_invite-user-drawer';
import { RoleEditDetailsDrawer } from '../../routes/authed/staff/tenants/$tenantId/roles/_role-edit-details-drawer';
import { RoleFormDrawer } from '../../routes/authed/staff/tenants/$tenantId/roles/_role-form-drawer';
import {
	getRoleFormValues,
	type RoleFormValues,
} from '../../routes/authed/staff/tenants/$tenantId/roles/_role-form-schema';
import { CreatePostDrawer } from '../../routes/authed/tenant/posts/_create-post-drawer';
import { AggregatorKeyDrawer } from '../../routes/authed/tenant/settings/_aggregator-key-drawer';
import { BlueskyConnectDrawer } from '../../routes/authed/tenant/settings/_bluesky-connect-drawer';
import { ChangeMemberRolesDrawer } from '../../routes/authed/tenant/settings/_change-member-roles-drawer';
import { DiscordConnectDrawer } from '../../routes/authed/tenant/settings/_discord-connect-drawer';
import { InviteMemberDrawer } from '../../routes/authed/tenant/settings/_invite-member-drawer';
import { MastodonConnectDrawer } from '../../routes/authed/tenant/settings/_mastodon-connect-drawer';
import { VisibilityDrawer } from '../../routes/authed/tenant/settings/_visibility-drawer';

const noop = () => undefined;

registerDrawerGuardLifecycle();
beforeAll(removeSeededGuardFixtures);

const renderDrawerByCallSiteId = {
	'role-create': () => {
		// RoleFormDrawer receives its RHF instance from its host page, so
		// the guard mounts it through a minimal owner component mirroring
		// that contract instead of rendering it bare.
		const RoleCreateGuardHarness = () => {
			const methods = useForm<RoleFormValues>({
				defaultValues: getRoleFormValues(),
			});

			return (
				<RoleFormDrawer
					tenantId="tenant-1"
					isOpen
					onOpenChange={noop}
					onSaved={noop}
					onSessionExpired={noop}
					methods={methods}
				/>
			);
		};

		render(<RoleCreateGuardHarness />);
	},
	'role-edit': () => {
		render(
			<RoleEditDetailsDrawer
				tenantId="tenant-1"
				isOpen
				role={{
					id: 'role-1',
					name: 'Author',
					description: 'Draft posts',
					icon: null,
					tone: null,
				}}
				onOpenChange={noop}
				onSaved={noop}
				onSessionExpired={noop}
			/>,
		);
	},
	'tenant-user-invite': () => {
		render(
			<InviteTenantUserDrawer
				tenantId="tenant-1"
				isOpen
				onOpenChange={noop}
				onRequestClose={noop}
				onInvited={noop}
				onSessionExpired={noop}
			/>,
		);
	},
	'staff-user-email-change': () => {
		render(
			<ChangeStaffUserEmailDialog
				userId="user-1"
				currentEmail="rui@latticecloud.com"
				isOpen
				onOpenChange={noop}
				onUpdated={noop}
				onSessionExpired={noop}
			/>,
		);
	},
	'tenant-post-create': () => {
		render(<CreatePostDrawer open onOpenChange={noop} tenantId="tenant-1" />);
	},
	'tenant-user-link-companies': () => {
		render(
			<LinkCompaniesDrawerHost userId="user-1" isOpen onOpenChange={noop} />,
		);
	},
	'staff-role-edit': () => {
		render(
			<StaffRoleEditDetailsDrawer
				isOpen
				role={{
					id: 'role-1',
					name: 'Author',
					description: 'Draft posts',
					icon: null,
					tone: null,
				}}
				onOpenChange={noop}
				onSaved={noop}
				onSessionExpired={noop}
			/>,
		);
	},
	'tenant-member-invite': () => {
		render(
			<InviteMemberDrawer
				tenantId="tenant-1"
				tenantName="Acme"
				isOpen
				onOpenChange={noop}
			/>,
		);
	},
	'tenant-member-change-roles': () => {
		render(
			<ChangeMemberRolesDrawer
				userId="user-1"
				member={{
					id: 'user-1',
					userAccountId: 'account-1',
					firstName: 'Ada',
					lastName: 'Lovelace',
					email: 'ada@example.com',
					isFullAccess: false,
					roles: ['Editors'],
					roleItems: [
						{
							id: 'role-1',
							name: 'Editors',
							isDefault: false,
							isFullAccess: false,
						},
					],
					status: 'Active',
					avatarUrl: null,
					displayName: 'Ada Lovelace',
				}}
				tenantId="tenant-1"
				tenantName="Acme"
				roster="ready"
				onUnavailable={noop}
				actorUserId="actor-1"
				onOpenChange={noop}
			/>,
		);
	},
	'bluesky-connect': () => {
		render(
			<BlueskyConnectDrawer
				mode="connect"
				open
				tenantId="tenant-1"
				onOpenChange={noop}
			/>,
		);
	},
	'mastodon-connect': () => {
		render(
			<MastodonConnectDrawer open tenantId="tenant-1" onOpenChange={noop} />,
		);
	},
	'discord-connect': () => {
		render(
			<DiscordConnectDrawer open tenantId="tenant-1" onOpenChange={noop} />,
		);
	},
	'aggregator-key': () => {
		render(
			<AggregatorKeyDrawer
				aggregator={{
					kind: 'partner',
					displayName: 'Partner',
					keyHelpUrl: 'https://example.com/help',
					supportedPlatforms: ['facebook'],
					connection: null,
				}}
				tenantId="tenant-1"
				onOpenChange={noop}
			/>,
		);
	},
	'social-account-visibility': () => {
		render(
			<VisibilityDrawer
				account={{
					id: 'a1',
					provider: 'mastodon',
					displayHandle: 'me@social.example',
					statusWire: 'active',
					tone: 'success',
					statusLabelKey: 'settings:status-active',
					lastSuccessAt: null,
					projectIds: [],
					defaultVisibility: 'public',
					deliveryRoute: 'native',
					aggregatorKind: null,
					aggregatorAccountId: null,
					failureReason: null,
					lastError: null,
				}}
				tenantId="tenant-1"
				onOpenChange={noop}
			/>,
		);
	},
} satisfies Record<DrawerFormCallSiteId, () => void>;

const expectDrawerFormChain = (testId: string): void => {
	const surface = screen.getByTestId(testId);
	expect(surface.className).toContain('publy-drawer');

	const form = surface.querySelector('form.publy-drawer-form');
	expect(form).not.toBeNull();
	expect(form?.parentElement).toBe(surface);
	expect(form?.className).toContain('space-y-4');

	const body = surface.querySelector('[data-slot="drawer-body"]');
	const footer = surface.querySelector('[data-slot="drawer-footer"]');
	expect(body).not.toBeNull();
	expect(footer).not.toBeNull();
	expect(body?.parentElement).toBe(form);
	expect(footer?.parentElement).toBe(form);
};

const SpacingReferenceForm = () => {
	const methods = useForm<{ probe: string }>();

	return (
		<Form
			methods={methods}
			slotProps={{ form: { className: 'spacing-reference' } }}
		>
			probe
		</Form>
	);
};

describe('drawer surface flex chain guard (#990)', () => {
	test('the inventory contains every real drawer surface file', () => {
		const expectedInventory = [
			...DRAWER_FORM_CALL_SITES.map((callSite) => callSite.sourceFile),
			...FORM_LESS_DRAWER_SURFACE_FILES,
		].sort();

		const scan = scanDrawerSurfaces();
		expect(scan.discovered).toEqual(expectedInventory);

		// The two inventory lists are NOT interchangeable: a file whose JSX
		// contains a DrawerForm tag is a form-bearing drawer and must be in
		// DRAWER_FORM_CALL_SITES (where the render tests + e2e openers run).
		// FORM_LESS_DRAWER_SURFACE_FILES has no render obligation at all, so
		// filing a form-bearing drawer there must fail — that is the exact
		// escape the unguarded list used to offer.
		expect(scan.formBearing).toEqual(
			DRAWER_FORM_CALL_SITES.map((callSite) => callSite.sourceFile).sort(),
		);
	});

	test('every real drawer surface keeps body and footer as direct children of the form or the surface', () => {
		expect(scanDrawerSurfaces().violations).toEqual([]);
	});

	for (const callSite of DRAWER_FORM_CALL_SITES) {
		test(`${callSite.name} keeps DrawerBody + DrawerFooter as direct children of the drawer form`, () => {
			renderDrawerByCallSiteId[callSite.id]();
			expectDrawerFormChain(callSite.drawerTestId);
		});
	}

	test('the drawer form wrapper preserves the general form inter-child spacing', () => {
		renderDrawerByCallSiteId['role-create']();
		render(
			<div data-testid="general-form-spacing-reference">
				<SpacingReferenceForm />
			</div>,
		);

		const drawerForm = screen
			.getByTestId('role-form-drawer')
			.querySelector('form.publy-drawer-form');
		const generalForm = screen
			.getByTestId('general-form-spacing-reference')
			.querySelector('form');
		expect(drawerForm).not.toBeNull();
		expect(generalForm).not.toBeNull();

		const spacingClasses = (className: string): string[] =>
			className
				.split(/\s+/)
				.filter((token) => token.startsWith('space-y-'))
				.sort();
		expect(spacingClasses(drawerForm?.className ?? '')).toEqual(
			spacingClasses(generalForm?.className ?? ''),
		);
	});
});
