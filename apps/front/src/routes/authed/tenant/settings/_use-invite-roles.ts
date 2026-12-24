import { useTranslation } from 'react-i18next';
import {
	toRoleLoadErrorMessage,
	toRolePickerOption,
} from '~/components/roles/role-picker-options';
import { useRolePickerState } from '~/components/roles/use-role-picker-source';
import {
	type TenantRoleRow,
	tenantRolePickerVariables,
	useTenantRolePickerQuery,
} from '~/lib/query/tenant-roles';

const lockedReason = (
	row: TenantRoleRow,
	t: (key: string) => string,
): string | undefined => {
	if (row.mayGive) {
		return undefined;
	}

	return t(
		row.isFullAccess ? 'invite-owner-role-reason' : 'invite-role-unheld-reason',
	);
};

/** Tenant side of the role picker: its query. A role the actor may not give
 * (`mayGive` false) stays listed but locked, with the reason. */
export const useInviteRoles = ({ tenantId }: { tenantId: string }) => {
	const { t } = useTranslation(['settings', 'common']);
	const picker = useRolePickerState<TenantRoleRow>();
	const rolesQuery = useTenantRolePickerQuery({
		...tenantRolePickerVariables(tenantId),
		q: picker.q,
		cursor: picker.cursor,
	});
	const view = picker.view(rolesQuery);

	return {
		search: picker.search,
		onSearchChange: picker.setSearch,
		options: view.rows.map((row) =>
			toRolePickerOption(row, t, lockedReason(row, t)),
		),
		status: view.status,
		error: toRoleLoadErrorMessage(view.error, t('common:unable-to-load-roles')),
		onLoadMore: view.loadMore,
		onRetry: view.retry,
	};
};
