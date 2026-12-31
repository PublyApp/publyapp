import { createFileRoute } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import QueryDisplay from '~/components/query-display';
import { Button } from '~/components/ui/button';
import {
	DangerZoneCard,
	DangerZoneRow,
	DetailAside,
	DetailGrid,
	DetailMain,
} from '~/components/ui/detail-layout';
import { toAssignedStaffRoles } from '~/lib/query/staff-users';

import { AccountCard } from './_account-card';
import { AssignedRolesCard } from './_assigned-roles-card';
import { AssignedRolesLoadingCard } from './_assigned-roles-loading-card';
import { ContactDetailsCard } from './_contact-details-card';
import { staffUserCrumbsBase } from './_crumbs';
import { useStaffUserOverviewContext } from './_overview-context';

const StaffUserOverviewTab = () => {
	const { t } = useTranslation(['staff-users', 'common']);
	const {
		user,
		locale,
		query,
		maxRolesPerUser,
		isOwnAccount,
		canSuspend,
		canReactivate,
		mayChangeStatus,
		mayDelete,
		suspendLabelKey,
		suspendDescription,
		isDeletePending,
		onOpenSuspendDialog,
		onOpenDeleteDialog,
	} = useStaffUserOverviewContext();

	const renderRolesCard = () => (
		<QueryDisplay
			query={query}
			LoadingSlot={<AssignedRolesLoadingCard />}
			ErrorSlot={
				<div
					data-testid="staff-user-roles-error"
					className="space-y-3 rounded-[var(--publy-radius-card)] bg-[var(--publy-surface)] p-4 shadow-[var(--publy-shadow-ring)] text-sm text-muted-foreground"
				>
					<p>{t('unable-to-load-assigned-roles')}</p>
					<Button
						type="button"
						variant="outline"
						size="sm"
						onClick={() => void query.refetch()}
					>
						{t('common:try-again')}
					</Button>
				</div>
			}
		>
			{({ data }) => (
				<AssignedRolesCard
					roles={toAssignedStaffRoles(data)}
					maxRoles={maxRolesPerUser}
				/>
			)}
		</QueryDisplay>
	);

	return (
		<DetailGrid>
			<DetailMain>
				<ContactDetailsCard details={user} locale={locale} />
				{renderRolesCard()}
			</DetailMain>
			<DetailAside>
				<AccountCard displayId={user.id} />
				{isOwnAccount || (!mayChangeStatus && !mayDelete) ? null : (
					<DangerZoneCard title={t('common:danger-zone')}>
						{mayChangeStatus ? (
							<DangerZoneRow
								title={t('suspend-or-reactivate')}
								description={suspendDescription}
								action={
									<Button
										type="button"
										variant="destructive"
										size="sm"
										onClick={onOpenSuspendDialog}
										disabled={!canSuspend && !canReactivate}
									>
										{t(`common:${suspendLabelKey}`)}
									</Button>
								}
							/>
						) : null}
						{mayDelete ? (
							<DangerZoneRow
								title={t('confirm-delete-staff-user-title')}
								description={t('confirm-delete-staff-user-message')}
								action={
									<Button
										type="button"
										variant="destructive"
										size="sm"
										onClick={onOpenDeleteDialog}
										disabled={isDeletePending}
									>
										{t('common:delete')}
									</Button>
								}
							/>
						) : null}
					</DangerZoneCard>
				)}
			</DetailAside>
		</DetailGrid>
	);
};

export const Route = createFileRoute(
	'/_authed-layout/staff/staff-users/$userId/',
)({
	staticData: {
		i18nNamespaces: ['staff-users'],
		crumbs: staffUserCrumbsBase,
	},
	component: StaffUserOverviewTab,
});
