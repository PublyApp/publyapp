import type { AddPanelSearchResult } from '@radandevist/radan-ui/add-panel';
import { IconLink } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { AddItemsDrawer } from '~/components/add-panel/add-items-drawer';
import { ADD_ITEMS_LIMIT } from '~/components/add-panel/add-items-panel';
import { AddPeopleCta } from '~/components/add-panel/add-people-cta';
import { reportSaveFailure } from '~/components/add-panel/report-save-failure';
import type { AddPeopleFlow } from '~/components/add-panel/use-add-people-flow';
import { BrandTile } from '~/components/ui/initials-avatar';
import {
	invalidateGlobalTenantUsers,
	staffGlobalTenantUsersApi,
	toGlobalTenantUserBulkUnlinkSummary,
	toTenantPickerOptions,
	useLinkGlobalTenantUserCompaniesMutation,
} from '~/lib/query/staff-global-tenant-users';
import { invalidateAllStaffTenantScopes } from '~/lib/query/staff-tenants';
import { formatTenantStatusLabel } from '~/lib/tenant-status';
import { trimSearchText } from '~/lib/url-state/table-search-params';

/** « Link organizations »: the button in the header of the tab. */
export const LinkOrganizationsCta = ({ flow }: { flow: AddPeopleFlow }) => {
	const { t } = useTranslation('common');

	return (
		<AddPeopleCta
			flow={flow}
			testId="link-companies-button"
			label={t('link-organizations-title')}
			icon={<IconLink aria-hidden="true" className="size-4" />}
		/>
	);
};

/** The organizations that match, the ones this person already belongs to marked as there. */
export const LinkOrganizationsDrawer = ({
	userId,
	flow,
	onSessionExpired,
}: {
	userId: string;
	flow: AddPeopleFlow;
	onSessionExpired: () => void;
}) => {
	const { t, i18n } = useTranslation('common');
	const queryClient = useQueryClient();
	const link = useLinkGlobalTenantUserCompaniesMutation();

	const search = async (query: string): Promise<AddPanelSearchResult> => {
		const answer = await queryClient.query(
			staffGlobalTenantUsersApi.tenantPicker.getFetchOptions({
				q: trimSearchText(query),
				size: ADD_ITEMS_LIMIT,
				linkedUserId: userId,
			}),
		);
		const options = toTenantPickerOptions(answer);
		return {
			items: options.map((option) => ({
				id: option.id,
				name: option.name,
				detail: option.status
					? formatTenantStatusLabel(option.status, t)
					: undefined,
				present: option.isLinked,
				picture: (
					<BrandTile
						name={option.name}
						logoUrl={option.logoUrl}
						className="size-8 text-[11px]"
					/>
				),
			})),
			total: Math.max(answer?.totalCount ?? 0, options.length),
		};
	};

	// The seat-limit sentence of the response says « people reached »; here it is the organisation that is full.
	const refusalText = (item: {
		translationKey?: string | null;
		limit?: number | null;
		error?: string | null;
	}) =>
		item.translationKey === 'tenant-seat-limit-reached'
			? t('link-organizations-seat-limit', { count: item.limit ?? 0 })
			: item.translationKey
				? i18n.t(item.translationKey, {
						ns: 'response-message',
						count: item.limit ?? undefined,
					})
				: (item.error ?? '');

	const assign = async (tenantIds: string[]) => {
		const result = await link.mutateAsync({ userId, tenantIds });
		await Promise.all([
			invalidateGlobalTenantUsers(queryClient),
			invalidateAllStaffTenantScopes(queryClient),
		]);
		return toGlobalTenantUserBulkUnlinkSummary(result).failedItems.flatMap(
			(item) =>
				item.tenantId
					? [
							{
								id: item.tenantId,
								reason: refusalText(item),
							},
						]
					: [],
		);
	};

	return (
		<AddItemsDrawer
			kind="link-organizations"
			vars={{}}
			flow={flow}
			savedMessage={(count) =>
				t('tenant-user-company-assign-success', { count })
			}
			reportFailure={(error) =>
				reportSaveFailure(error, t('link-organizations-user-gone'))
			}
			search={search}
			assign={assign}
			onSessionExpired={onSessionExpired}
		/>
	);
};
