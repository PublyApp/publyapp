import { createContext, useContext, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
	toRoleLoadErrorMessage,
	toRolePickerOption,
	type RolePickerOption,
} from '~/components/roles/role-picker-options';
import { useRolePickerState } from '~/components/roles/use-role-picker-source';
import {
	toStaffTenantRoleRows,
	useStaffTenantRolesQuery,
	type StaffTenantRoleRow,
} from '~/lib/query/staff-tenant-roles';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { inviteRolesQuery } from './_queries';

/** Every role seen by any picker of the drawer, by id. The drawer provides one
 * map to all its pickers, so a row added later (pasted e-mails) shows the name
 * of a role found by search in another picker, never its id. */
export const KnownRolesContext = createContext<Map<
	string,
	StaffTenantRoleRow
> | null>(null);

/** The staff invite forms keep role ids; the picker needs labelled options. */
const useKnownRoles = (rows: StaffTenantRoleRow[]) => {
	const [own] = useState(() => new Map<string, StaffTenantRoleRow>());
	const known = useContext(KnownRolesContext) ?? own;
	// Remembered while rendering (a ref-like cache, no state): a chip never
	// lags a render behind, and no picker has to re-render the others.
	for (const row of rows) {
		known.set(row.id, row);
	}

	return known;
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
		// A session-killing failure bounces through the central 401 redirect
		// instead of leaving a stale picker.
		isFatal: rolesQuery.isError && shouldLogoutForFailure(rolesQuery.error),
		toSelected: (ids: string[]): RolePickerOption[] =>
			ids.map((id) => {
				const known = knownRoles.get(id);

				return known ? toOption(known) : { id, label: id, description: null };
			}),
	};
};
