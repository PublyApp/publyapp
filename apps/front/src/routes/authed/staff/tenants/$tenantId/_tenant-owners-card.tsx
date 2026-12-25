import { Link } from '@tanstack/react-router';
import QueryDisplay, {
	type QueryDisplayQuery,
} from '~/components/query-display';
import { FieldRowsSkeleton } from '~/components/ui/detail-skeleton';
import { PersonAvatar } from '~/components/ui/person-avatar';
import { toStaffTenantUserRows } from '~/lib/query/staff-tenant-users';
import type { useStaffTenantUsersQuery } from '~/lib/query/staff-tenant-users';
import type { StaffTenantDetails } from '~/lib/query/staff-tenants';

export const OwnersCard = ({
	tenant,
	query,
	t,
}: {
	tenant: StaffTenantDetails;
	query: ReturnType<typeof useStaffTenantUsersQuery>;
	t: (key: string) => string;
}) => {
	// The query asks the API for full-access members only; the header count is
	// the API's own owners count, exact even when more owners exist than rows shown.
	const rows = toStaffTenantUserRows(query.data?.data);
	// `QueryDisplay` reads emptiness from `data`; hand it the owner rows.
	const stateQuery: QueryDisplayQuery = { ...query, data: rows };

	return (
		<section className="rounded-[var(--publy-radius-card)] bg-card shadow-[var(--publy-shadow-ring)]">
			<div className="publy-card-header">
				<p className="publy-type-section-title">
					{t('owners')} · {tenant.ownersCount}
				</p>
				<Link
					to="/staff/tenants/$tenantId/users"
					params={{ tenantId: tenant.id }}
					search={{ role: 'full_access' }}
					className="text-xs font-medium text-muted-foreground hover:text-foreground"
				>
					{t('see-all')}
				</Link>
			</div>
			<div data-testid="tenant-owners-rows">
				<QueryDisplay
					query={stateQuery}
					LoadingSlot={
						<FieldRowsSkeleton
							count={2}
							rowClassName="h-9 w-full"
							className="px-[18px] py-3"
						/>
					}
					ErrorSlot={
						<p className="px-4 py-4 text-xs text-muted-foreground">
							{t('tenant-owners-preview-error')}
						</p>
					}
					EmptySlot={
						<p className="px-4 py-4 text-xs text-muted-foreground">
							{t('no-tenant-owners')}
						</p>
					}
				>
					<div className="divide-y divide-[color:var(--publy-row-border)]">
						{rows.map((row) => (
							<div
								key={row.id}
								className="flex items-center gap-3 px-[18px] py-[11px]"
							>
								<PersonAvatar
									name={row.displayName}
									avatarUrl={row.avatarUrl}
								/>
								<div className="min-w-0 flex-1">
									<p className="truncate text-[13px] font-medium text-foreground">
										{row.displayName}
									</p>
									<p className="truncate text-xs text-muted-foreground">
										{row.email}
									</p>
								</div>
								<span className="publy-detail-chip publy-detail-chip--amber shrink-0">
									{t('owner-chip-label')}
								</span>
							</div>
						))}
					</div>
				</QueryDisplay>
			</div>
		</section>
	);
};
