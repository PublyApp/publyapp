import { IconShieldCheck } from '@tabler/icons-react';
import { useRouter } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NO_NARROWING } from '~/components/list/list-narrowing';
import { DataTable } from '~/components/table/data-table';
import { useCursorPagination } from '~/components/table/use-cursor-pagination';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import {
	TENANT_ROLES_PAGE_SIZE,
	TENANT_ROLES_SORT,
	useTenantRolesQuery,
} from '~/lib/query/tenant-roles';

import { ReadOnlyBadge } from '../_workspace-page-parts';
import { makeRoleColumns } from './_roles-columns';
import { makeRolePhoneCard } from './_roles-phone-card';

/** The list has no sort control; the table still wants a sort state. */
const NO_SORT = {
	id: TENANT_ROLES_SORT.sortId,
	order: TENANT_ROLES_SORT.sortOrder,
};

/** Cards exist only on a phone: after a tap, the permissions open under the
 * whole list, so bring them to the top and move focus to their heading. The
 * navigation resolves before the card is in the page: reveal on the next frame. */
const revealPermissions = () => {
	const card = document.querySelector(
		'[data-testid="tenant-settings-role-permissions"]',
	);
	card?.scrollIntoView();
	card?.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
};

/** Read-only role list, cursor-paginated like the members lists. */
export const RolesListCard = ({
	tenantId,
	selectedRoleId,
}: {
	tenantId: string | null;
	selectedRoleId: string | undefined;
}) => {
	const { t } = useTranslation(['settings', 'common']);
	const router = useRouter();
	const [size, setSize] = useState(TENANT_ROLES_PAGE_SIZE);
	const cursor = useCursorPagination({
		...TENANT_ROLES_SORT,
		size,
		// A tenant switch must never replay a cursor minted for another tenant.
		scopeKey: tenantId ?? '',
	});
	const query = useTenantRolesQuery({
		tenantId,
		cursor: cursor.cursor,
		size,
		...TENANT_ROLES_SORT,
	});

	return (
		<Card data-testid="tenant-settings-roles-list">
			<CardHeader>
				<CardTitle>{t('common:roles')}</CardTitle>
				<ReadOnlyBadge />
			</CardHeader>
			<CardContent>
				<DataTable
					placement="card"
					testId="tenant-settings-roles-table"
					ariaLabel={t('common:tenant-roles-table-aria-label')}
					columns={makeRoleColumns(t, selectedRoleId)}
					phoneCard={makeRolePhoneCard({
						t,
						selectedRoleId,
						onOpen: (role) =>
							void router
								.navigate({
									to: '/tenant/settings/roles',
									search: { role },
									resetScroll: false,
								})
								.then(() => requestAnimationFrame(revealPermissions)),
					})}
					rows={query.data?.rows ?? []}
					query={query}
					narrowing={NO_NARROWING}
					pagination={{
						pageIndex: cursor.pageIndex,
						hasPreviousPage: cursor.hasPreviousPage,
						hasNextPage: query.data?.nextCursor != null,
						isPaginationPending: query.isFetching,
						onNextPage: () =>
							cursor.advance(query.data?.nextCursor ?? undefined),
						onPreviousPage: cursor.retreat,
					}}
					getRowLabel={(row) => row.name}
					emptyIcon={IconShieldCheck}
					emptyTitle={t('roles-empty-title')}
					emptyContent={t('roles-empty-description')}
					sort={NO_SORT}
					onSortChange={() => {}}
					size={size}
					onSizeChange={setSize}
				/>
			</CardContent>
		</Card>
	);
};
