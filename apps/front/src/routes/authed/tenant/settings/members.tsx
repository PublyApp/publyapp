import { createFileRoute } from '@tanstack/react-router';
import { tenantPermissionsApi } from '~/lib/query/permissions-api';
import { preloadRouteQueries } from '~/lib/query/route-preload';
import {
	TENANT_MEMBERS_PAGE_SIZE,
	TENANT_MEMBERS_SORT,
	tenantMembersApi,
} from '~/lib/query/tenant-members';
import {
	resolveWorkspaceTenantIdFromCache,
	useResolvedWorkspaceTenant,
	tenantsForPickerQueryOptions,
} from '~/lib/query/tenants-for-picker';

import { WorkspacePageHeader } from '../_workspace-page-parts';
import { PendingInvitationsCard, TeamMembersCard } from './_members-cards';

/** The page's queries; the loader warms the cards' first page only. */
const tenantMembersPageQueries = ({ tenantId }: { tenantId: string }) => ({
	members: {
		options: tenantMembersApi.members,
		variables: {
			tenantId,
			size: TENANT_MEMBERS_PAGE_SIZE,
			...TENANT_MEMBERS_SORT,
		},
	},
	invitations: {
		options: tenantMembersApi.invitations,
		variables: {
			tenantId,
			size: TENANT_MEMBERS_PAGE_SIZE,
			...TENANT_MEMBERS_SORT,
		},
	},
	permissions: { options: tenantPermissionsApi.effective, variables: tenantId },
	picker: { options: tenantsForPickerQueryOptions, variables: {} },
});

/** Org members: the roster (with row actions for those who may) and the pending invitations. */
const TenantSettingsMembersPage = () => {
	const tenant = useResolvedWorkspaceTenant();
	const tenantId = tenant?.id ?? null;

	return (
		<div className="space-y-5" data-testid="tenant-settings-members-page">
			<WorkspacePageHeader titleKey="members" />
			<TeamMembersCard tenantId={tenantId} tenantName={tenant?.name ?? null} />
			<PendingInvitationsCard tenantId={tenantId} />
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
		loader: ({ context }) => {
			const tenantId = resolveWorkspaceTenantIdFromCache(context.queryClient);
			if (tenantId === null) {
				return;
			}
			preloadRouteQueries(
				context.queryClient,
				tenantMembersPageQueries({ tenantId }),
			);
		},
		component: TenantSettingsMembersPage,
	},
);
