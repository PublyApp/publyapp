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
import { getLocalizedFailureMessage } from '~/lib/i18n/localized-failure-message';
import { useResponseMessageTranslator } from '~/lib/i18n/use-response-message-translator';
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

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';

type FailedItem = { translationKey?: string | null; limit?: number | null };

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
	const translate = useResponseMessageTranslator();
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
				// The code first: two organisations can share a name, never a code.
				detail:
					[
						option.code,
						option.status ? formatTenantStatusLabel(option.status, t) : null,
					]
						.filter(Boolean)
						.join(' · ') || undefined,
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
	const refusalText = ({ translationKey, limit }: FailedItem): string => {
		if (translationKey === 'tenant-seat-limit-reached') {
			return t('link-organizations-seat-limit', { count: limit ?? 0 });
		}
		if (!translationKey) {
			// The server's text is English and has no key: say it in ours.
			return t('link-organizations-not-linked');
		}

		return i18n.t(translationKey, {
			ns: 'response-message',
			count: limit ?? undefined,
		});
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
			explainSearchFailure={(error) =>
				getLocalizedFailureMessage(toApiFailure(error), { translate })
			}
			assign={assign}
			onSessionExpired={onSessionExpired}
		/>
	);
};
