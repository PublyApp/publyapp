import { Tabs } from '@radandevist/radan-ui/tabs';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
	TENANT_MEMBERS_PAGE_SIZE,
	TENANT_MEMBERS_SORT,
	useTenantMembersQuery,
	useTenantPendingInvitationsQuery,
} from '~/lib/query/tenant-members';

/** The API gives no total: the first page's rows, « 50+ » when more follow. */
const TabCount = ({
	page,
}: {
	page?: { data?: readonly unknown[] | null; nextCursor?: string | null };
}) =>
	page === undefined ? null : (
		<Tabs.Count>
			{page.data?.length ?? 0}
			{page.nextCursor == null ? '' : '+'}
		</Tabs.Count>
	);

/** Active members / pending invitations: links, the tab lives in `?tab=`. */
export const MembersTabs = ({
	tenantId,
	activeTab,
	hasInvitationsTab,
	children,
}: {
	tenantId: string | null;
	activeTab: 'members' | 'invitations';
	hasInvitationsTab: boolean;
	children: ReactNode;
}) => {
	const { t } = useTranslation(['settings', 'common']);
	// The lists' own first page: same cache entry, no extra request.
	const firstPage = { size: TENANT_MEMBERS_PAGE_SIZE, ...TENANT_MEMBERS_SORT };
	const members = useTenantMembersQuery({ tenantId, ...firstPage });
	const invitations = useTenantPendingInvitationsQuery({
		tenantId: hasInvitationsTab ? tenantId : null,
		...firstPage,
	});

	return (
		<Tabs value={activeTab}>
			<Tabs.List aria-label={t('common:members')}>
				<Tabs.Tab
					value="members"
					render={
						<Link
							to="/tenant/settings/members"
							activeOptions={{ exact: true }}
						/>
					}
				>
					{t('active-members')}
					<TabCount page={members.data} />
				</Tabs.Tab>
				{hasInvitationsTab ? (
					<Tabs.Tab
						value="invitations"
						render={
							<Link
								to="/tenant/settings/members"
								search={{ tab: 'invitations' }}
								activeOptions={{ exact: true }}
							/>
						}
					>
						{t('common:pending-invitations')}
						<TabCount page={invitations.data} />
					</Tabs.Tab>
				) : null}
			</Tabs.List>
			<Tabs.Panel value={activeTab} className="mt-5">
				{children}
			</Tabs.Panel>
		</Tabs>
	);
};
