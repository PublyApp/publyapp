import { IconPlus } from '@tabler/icons-react';
import { createFileRoute } from '@tanstack/react-router';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '~/components/ui/button';
import {
	TENANT_PERMISSION,
	toEffectivePermissions,
	type PermissionsPayload,
} from '~/lib/permissions/effective-permissions';
import { usePermissions } from '~/lib/permissions/use-permissions';
import { tenantPermissionsApi } from '~/lib/query/permissions-api';
import {
	preloadRouteQueries,
	type RouteQuerySpecEntry,
} from '~/lib/query/route-preload';
import {
	TENANT_MEMBERS_PAGE_SIZE,
	TENANT_MEMBERS_SORT,
	tenantMembersApi,
} from '~/lib/query/tenant-members';
import {
	tenantRolePickerVariables,
	tenantRolesApi,
} from '~/lib/query/tenant-roles';
import {
	resolveWorkspaceTenantIdFromCache,
	useResolvedWorkspaceTenant,
	tenantsForPickerApi,
} from '~/lib/query/tenants-for-picker';

import { WorkspacePageHeader } from '../_workspace-page-parts';
import { InviteMemberDrawer } from './_invite-member-drawer';
import { PendingInvitationsCard, TeamMembersCard } from './_members-cards';
import { MembersTabs } from './_members-tabs';

type MembersSearch = { tab?: 'invitations'; invite?: 1; roles?: string };

/** The page's queries; the loader warms the first page of both tabs (the
 * tab bar counts them), plus the picker's when a role drawer is open (`?invite=1`, `?roles=`). */
const tenantMembersPageQueries = ({
	tenantId,
	isRolePickerOpen,
	cachedPermissions,
}: {
	tenantId: string;
	isRolePickerOpen: boolean;
	/** `undefined` while not loaded: the invitations are warmed, the API decides. */
	cachedPermissions: PermissionsPayload | undefined;
}) => {
	const variables = {
		tenantId,
		size: TENANT_MEMBERS_PAGE_SIZE,
		...TENANT_MEMBERS_SORT,
	};
	const members = { options: tenantMembersApi.members, variables };
	const invitations = { options: tenantMembersApi.invitations, variables };
	const permissions = {
		options: tenantPermissionsApi.effective,
		variables: tenantId,
	};
	const picker = { options: tenantsForPickerApi.list, variables: undefined };
	const roles = {
		options: tenantRolesApi.roles,
		variables: tenantRolePickerVariables(tenantId),
	};

	const isInvitationsRefused =
		cachedPermissions !== undefined &&
		!toEffectivePermissions(cachedPermissions).can(
			TENANT_PERMISSION.invitationsView,
		);
	const always = { members, permissions, picker };
	const lists = isInvitationsRefused ? always : { ...always, invitations };
	const spec: Record<string, RouteQuerySpecEntry> = isRolePickerOpen
		? { ...lists, roles }
		: lists;

	return { spec };
};

/** Org members: the roster (with row actions for those who may) and the pending invitations. */
const TenantSettingsMembersPage = () => {
	const tenant = useResolvedWorkspaceTenant();
	const tenantId = tenant?.id ?? null;
	const { t } = useTranslation('common');
	const { t: tSettings } = useTranslation('settings');
	const { status, can } = usePermissions();
	const { tab, invite, roles } = Route.useSearch();
	const navigate = Route.useNavigate();
	// The drawer's close returns focus to the button that opened it.
	const inviteButtonRef = useRef<HTMLButtonElement>(null);
	const canInvite = can(TENANT_PERMISSION.invitationsCreate) && tenant !== null;
	const isInvitationsUrl = tab === 'invitations';
	// `can` answers false while the permissions load or fail: keep the URL's tab,
	// the API still decides.
	const hasInvitationsTab =
		can(TENANT_PERMISSION.invitationsView) ||
		(status !== 'ready' && isInvitationsUrl);
	const activeTab =
		hasInvitationsTab && isInvitationsUrl ? 'invitations' : 'members';
	const setInviteOpen = (isOpen: boolean) => {
		void navigate({
			search: { tab, invite: isOpen ? 1 : undefined },
			resetScroll: false,
		});
	};

	const setChangeRolesUser = (userId?: string, replace?: boolean) => {
		void navigate({ search: { roles: userId }, replace, resetScroll: false });
	};

	return (
		<div className="space-y-5" data-testid="tenant-settings-members-page">
			<div className="flex items-end justify-between gap-3 max-sm:flex-col max-sm:items-start">
				<WorkspacePageHeader
					titleKey="members"
					description={tSettings('members-description', {
						name: tenant?.name ?? t('organization'),
					})}
				/>
				{canInvite ? (
					<Button
						ref={inviteButtonRef}
						data-testid="tenant-invite-member"
						onClick={() => setInviteOpen(true)}
					>
						<IconPlus aria-hidden="true" />
						{tSettings('invite-button')}
					</Button>
				) : null}
			</div>
			<MembersTabs
				tenantId={tenantId}
				activeTab={activeTab}
				hasInvitationsTab={hasInvitationsTab}
			>
				{activeTab === 'invitations' ? (
					<PendingInvitationsCard tenantId={tenantId} />
				) : (
					<TeamMembersCard
						tenantId={tenantId}
						tenantName={tenant?.name ?? null}
						changeRolesUserId={roles}
						onChangeRolesUserChange={setChangeRolesUser}
					/>
				)}
			</MembersTabs>
			{canInvite ? (
				<InviteMemberDrawer
					tenantId={tenant.id}
					tenantName={tenant.name ?? t('organization')}
					isOpen={invite === 1}
					onOpenChange={setInviteOpen}
					finalFocusRef={inviteButtonRef}
				/>
			) : null}
		</div>
	);
};

export const Route = createFileRoute('/_authed-layout/tenant/settings/members')(
	{
		staticData: {
			crumbs: () => [
				{ kind: 'label', labelKey: 'settings', to: '/tenant/settings' },
				{ kind: 'label', labelKey: 'members' },
			],
			i18nNamespaces: ['settings'],
		},
		validateSearch: (search): MembersSearch => ({
			...(search.tab === 'invitations' && { tab: 'invitations' as const }),
			...(search.invite === 1 && { invite: 1 as const }),
			...(typeof search.roles === 'string' &&
				search.roles !== '' && { roles: search.roles }),
		}),
		loaderDeps: ({ search }) => ({
			invite: search.invite,
			roles: search.roles,
		}),
		loader: ({ context, deps }) => {
			const tenantId = resolveWorkspaceTenantIdFromCache(context.queryClient);
			if (tenantId === null) {
				return;
			}
			preloadRouteQueries(
				context.queryClient,
				tenantMembersPageQueries({
					tenantId,
					isRolePickerOpen: deps.invite === 1 || deps.roles !== undefined,
					cachedPermissions:
						context.queryClient.getQueryData<PermissionsPayload>(
							tenantPermissionsApi.effective.getKey(tenantId),
						),
				}).spec,
			);
		},
		component: TenantSettingsMembersPage,
	},
);
