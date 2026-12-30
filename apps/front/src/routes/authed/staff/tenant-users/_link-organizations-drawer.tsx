import type { AddPanelSearchResult } from '@radandevist/radan-ui/add-panel';
import { IconLink } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
	ADD_ITEMS_LIMIT,
	AddItemsDrawer,
	reportSaveFailure,
} from '~/components/add-panel/add-items-drawer';
import type { AddItemsWords } from '~/components/add-panel/add-items-panel';
import { AddPeopleCta } from '~/components/add-panel/add-people-cta';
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

/** « Link organizations »: the button and its panel share one flow. */
export const LinkOrganizationsCta = ({ flow }: { flow: AddPeopleFlow }) => {
	const { t } = useTranslation('common');

	return (
		<AddPeopleCta
			flow={flow}
			testId="link-companies-button"
			label={t('link-companies')}
			icon={<IconLink aria-hidden="true" className="size-4" />}
		/>
	);
};

const useOrganizationWords = (): AddItemsWords => {
	const { t } = useTranslation('common');

	return {
		title: t('link-companies'),
		description: t('link-organizations-description'),
		searchLabel: t('search-tenants'),
		searchPlaceholder: t('search-tenants'),
		loading: t('link-organizations-loading'),
		empty: t('link-organizations-empty'),
		noResult: t('link-organizations-no-result'),
		removeLabel: (name) => t('link-organizations-remove', { name }),
		announce: (count) => t('link-organizations-chosen', { count }),
		itemLabel: (item) =>
			[item.name, item.detail, item.present && t('already-linked')]
				.filter(Boolean)
				.join(', '),
		caption: (shown, total) =>
			shown >= total
				? t('link-organizations-all', { count: total })
				: t('link-organizations-caption', { count: shown, total }),
		resultsCaption: (count) => t('link-organizations-found', { count }),
		moreHint: (count) => t('link-organizations-more', { count }),
		partlyRefused: (added, refused) =>
			t('link-organizations-partly-refused', { added, refused }),
		addLabel: (count) => t('link-organizations-add', { count }),
		confirmTitle: (count) => t('link-organizations-confirm-title', { count }),
		confirmDescription: (count) =>
			t('link-organizations-confirm-description', { count }),
		confirmLabel: (count) => t('link-organizations-add', { count }),
		failedSome: (count) => t('link-organizations-save-failed-some', { count }),
		leaveDescription: (count) =>
			t('link-organizations-leave-description', { count }),
	};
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
	const words = useOrganizationWords();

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
						className="size-8"
					/>
				),
			})),
			total: Math.max(answer?.totalCount ?? 0, options.length),
		};
	};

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
								reason: item.translationKey
									? i18n.t(item.translationKey, {
											ns: 'response-message',
											count: item.limit ?? undefined,
										})
									: (item.error ?? ''),
							},
						]
					: [],
		);
	};

	return (
		<AddItemsDrawer
			words={words}
			flow={flow}
			limit={ADD_ITEMS_LIMIT}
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
