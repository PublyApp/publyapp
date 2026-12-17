import { useState } from 'react';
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

/** The staff invite forms keep role ids; the picker needs labelled options.
 * Every role seen on any page this session is remembered, so a chip keeps its
 * translated name after its role leaves the loaded page. */
const useKnownRoles = (rows: StaffTenantRoleRow[]) => {
	const [known, setKnown] = useState(
		() => new Map<string, StaffTenantRoleRow>(),
	);
	const merged = new Map([
		...known,
		...rows.map((row) => [row.id, row] as const),
	]);
	// Folded in while rendering (not in an effect): a chip never lags a render behind.
	if (merged.size !== known.size) {
		setKnown(merged);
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
