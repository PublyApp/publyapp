import { Tabs } from '@radandevist/radan-ui/tabs';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import QueryDisplay, {
	type QueryDisplayQuery,
} from '~/components/query-display';
import {
	TENANT_MEMBERS_PAGE_SIZE,
	TENANT_MEMBERS_SORT,
	useTenantMembersQuery,
	useTenantPendingInvitationsQuery,
} from '~/lib/query/tenant-members';

/** The lists' own first page: same cache entry, no extra request. */
const FIRST_PAGE = { size: TENANT_MEMBERS_PAGE_SIZE, ...TENANT_MEMBERS_SORT };

type ListPage = {
	data?: readonly unknown[] | null;
	nextCursor?: string | null;
};

/** The API gives no total: the first page's rows, « 50+ » when more follow. */
const TabCount = ({ query }: { query: QueryDisplayQuery<ListPage> }) => (
	<QueryDisplay query={query} variant="discreet">
		{({ data }) => (
			<Tabs.Count>
				{`${data.data?.length ?? 0}${data.nextCursor == null ? '' : '+'}`}
			</Tabs.Count>
		)}
	</QueryDisplay>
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
	const members = useTenantMembersQuery({ tenantId, ...FIRST_PAGE });
	const invitations = useTenantPendingInvitationsQuery({
		tenantId: hasInvitationsTab ? tenantId : null,
		...FIRST_PAGE,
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
					<TabCount query={members} />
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
						<TabCount query={invitations} />
					</Tabs.Tab>
				) : null}
			</Tabs.List>
			<Tabs.Panel value={activeTab} className="mt-5">
				{children}
			</Tabs.Panel>
		</Tabs>
	);
};
