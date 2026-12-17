import { useTranslation } from 'react-i18next';
import {
	toRoleLoadErrorMessage,
	toRolePickerOption,
} from '~/components/roles/role-picker-options';
import { useRolePickerState } from '~/components/roles/use-role-picker-source';
import type { StaffTenantRoleRow } from '~/lib/query/staff-tenant-roles';
import {
	tenantRolePickerVariables,
	useTenantRolePickerQuery,
} from '~/lib/query/tenant-roles';

/** The tenant side of the shared role picker: its query, searched on the
 * server and read page by page. The Owner role stays listed but locked unless
 * the actor is an Owner (the server refuses it too). */
export const useInviteRoles = ({
	tenantId,
	isActorFullAccess,
}: {
	tenantId: string;
	isActorFullAccess: boolean;
}) => {
	const { t } = useTranslation(['settings', 'common']);
	const picker = useRolePickerState<StaffTenantRoleRow>();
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
			toRolePickerOption(
				row,
				t,
				row.isFullAccess && !isActorFullAccess
					? t('invite-owner-role-reason')
					: undefined,
			),
		),
		status: view.status,
		error: toRoleLoadErrorMessage(view.error, t('common:unable-to-load-roles')),
		onLoadMore: view.loadMore,
		onRetry: view.retry,
	};
};
