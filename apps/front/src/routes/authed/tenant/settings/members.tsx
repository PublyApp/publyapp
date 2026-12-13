import { createFileRoute } from '@tanstack/react-router';
import { preloadRouteQueries } from '~/lib/query/route-preload';
import {
	TENANT_MEMBERS_PAGE_SIZE,
	TENANT_MEMBERS_SORT,
	tenantMembersQueryOptions,
	tenantPendingInvitationsQueryOptions,
} from '~/lib/query/tenant-members';
import {
	resolveWorkspaceTenantIdFromCache,
	useResolvedWorkspaceTenantId,
	tenantsForPickerQueryOptions,
} from '~/lib/query/tenants-for-picker';

import { WorkspacePageHeader } from '../_workspace-page-parts';
import { PendingInvitationsCard, TeamMembersCard } from './_members-cards';

/** The page's queries; the loader warms the cards' first page only. */
const tenantMembersPageQueries = ({
	tenantId,
}: {
	tenantId: string | null;
}) => ({
	members: {
		options: tenantMembersQueryOptions,
		variables: {
			tenantId,
			size: TENANT_MEMBERS_PAGE_SIZE,
			...TENANT_MEMBERS_SORT,
		},
	},
	invitations: {
		options: tenantPendingInvitationsQueryOptions,
		variables: {
			tenantId,
			size: TENANT_MEMBERS_PAGE_SIZE,
			...TENANT_MEMBERS_SORT,
		},
	},
	picker: { options: tenantsForPickerQueryOptions, variables: {} },
});

/** Read-only org members: the roster and the pending invitations. */
const TenantSettingsMembersPage = () => {
	const tenantId = useResolvedWorkspaceTenantId();

	return (
		<div className="space-y-5" data-testid="tenant-settings-members-page">
			<WorkspacePageHeader titleKey="members" />
			<TeamMembersCard tenantId={tenantId} />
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
