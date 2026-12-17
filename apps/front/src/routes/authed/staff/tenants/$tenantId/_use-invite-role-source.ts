import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
	toRoleLoadErrorMessage,
	toRolePickerOption,
	type RolePickerOption,
} from '~/components/roles/role-picker-options';
import { useRolePickerState } from '~/components/roles/use-role-picker-source';
import {
	STAFF_TENANT_ROLES_QUERY_KEY,
	toStaffTenantRoleRows,
	useStaffTenantRolesQuery,
	type StaffTenantRoleRow,
	type staffTenantRolesQueryOptions,
} from '~/lib/query/staff-tenant-roles';

import { scopedKey } from '@org/shared-ts/lib/query/create-hooks';
import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { inviteRolesQuery } from './_queries';

type StaffRolesPage = Awaited<
	ReturnType<typeof staffTenantRolesQueryOptions.fetcher>
>;

/** Roles by id for the chips: every staff roles page in the query cache (any
 * picker's, so a row added from pasted e-mails names a role found elsewhere;
 * the cache dies with the session, a later page wins), then this picker's own,
 * then its current page. */
const useKnownRoles = (rows: StaffTenantRoleRow[]) => {
	const queryClient = useQueryClient();
	const [seen, setSeen] = useState(() => new Map<string, StaffTenantRoleRow>());
	const cached = queryClient
		.getQueriesData<StaffRolesPage>({
			queryKey: scopedKey('staff', STAFF_TENANT_ROLES_QUERY_KEY),
		})
		.flatMap(([, page]) => toStaffTenantRoleRows(page?.data ?? []));
	const merged = new Map(
		[...seen.values(), ...cached, ...rows].map((row) => [row.id, row] as const),
	);
	// Remembered while rendering: a chip never lags a render behind, and keeps
	// its name after its page leaves the cache.
	if (merged.size !== seen.size) {
		setSeen(merged);
	}

	return merged;
};

/** The staff side of the shared role picker: only its query differs. */
export const useInviteRoleSource = (tenantId: string) => {
	const { t } = useTranslation('common');
	const picker = useRolePickerState<StaffTenantRoleRow>();
	const rolesQuery = useStaffTenantRolesQuery({
		...inviteRolesQuery(tenantId).variables,
		q: picker.q,
		cursor: picker.cursor,
	});
	const view = picker.view({
		data: rolesQuery.data
			? {
					rows: toStaffTenantRoleRows(rolesQuery.data.data),
					nextCursor: rolesQuery.data.nextCursor ?? null,
				}
			: undefined,
		isPending: rolesQuery.isPending,
		isError: rolesQuery.isError,
		error: rolesQuery.error,
		refetch: rolesQuery.refetch,
	});
	const knownRoles = useKnownRoles(view.rows);
	const toOption = (row: StaffTenantRoleRow) => toRolePickerOption(row, t);

	return {
		search: picker.search,
		onSearchChange: picker.setSearch,
		options: view.rows.map(toOption),
		status: view.status,
		error: toRoleLoadErrorMessage(view.error, t('unable-to-load-roles')),
		onLoadMore: view.loadMore,
		onRetry: view.retry,
		isFatal: rolesQuery.isError && shouldLogoutForFailure(rolesQuery.error),
		toSelected: (ids: string[]): RolePickerOption[] =>
			ids.map((id) => {
				const known = knownRoles.get(id);

				return known ? toOption(known) : { id, label: id, description: null };
			}),
	};
};
