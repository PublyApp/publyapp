import type { DataTablePhoneCard } from '~/components/table/data-table-phone-card';
import { providerHasVisibility } from '~/lib/providers/provider-descriptors';
import {
	type SocialAccountRow,
	type SocialVisibility,
} from '~/lib/query/social-accounts';
import type { useTenantProjectsQuery } from '~/lib/query/tenant-projects';
import { formatDateTime } from '~/utils/format-time';

import { AccountNetwork } from './_account-network';
import { AggregatedFailureCause } from './_aggregator-account-recovery';
import {
	AccountRowActions,
	type AccountActionsContext,
} from './_integrations-row-actions';
import { IntegrationsStatusPill } from './_integrations-status-pill';
import { IntegrationsVisibleIn } from './_integrations-visible-in';

const VISIBILITY_KEYS: Record<SocialVisibility, string> = {
	public: 'settings:visibility-public',
	unlisted: 'settings:visibility-unlisted',
	private: 'settings:visibility-private',
};

/** The default visibility's label, as the table's column shows it. */
export const visibilityLabelKey = (visibility: SocialVisibility): string =>
	VISIBILITY_KEYS[visibility] ?? VISIBILITY_KEYS.public;

/** A connected account as a phone card: the table's columns, and the row menu
 * (when the user may manage accounts) at the end of the top line. */
export const makeAccountPhoneCard =
	({
		context,
		locale,
		canManage,
		query,
	}: {
		context: AccountActionsContext;
		locale: string;
		canManage: boolean;
		query: ReturnType<typeof useTenantProjectsQuery>;
	}): ((row: SocialAccountRow) => DataTablePhoneCard) =>
	(account) => {
		const { t, tenantId } = context;
		return {
			title: account.displayHandle,
			badges: <IntegrationsStatusPill row={account} />,
			actions: canManage ? (
				<AccountRowActions account={account} context={context} />
			) : undefined,
			figures: [
				{
					label: t('settings:col-provider'),
					value: <AccountNetwork account={account} tenantId={tenantId} t={t} />,
				},
				{
					label: t('settings:col-visibility'),
					value: providerHasVisibility(account.provider)
						? t(visibilityLabelKey(account.defaultVisibility))
						: '\u2014',
				},
				{
					label: t('settings:col-last-success'),
					value:
						account.lastSuccessAt === null
							? t('settings:last-success-never')
							: formatDateTime(account.lastSuccessAt, locale),
				},
			],
			// The sentence already starts with « Visible in »: no label above it.
			extra: (
				<div className="flex flex-col gap-1 text-sm">
					<IntegrationsVisibleIn
						projectIds={account.projectIds}
						query={query}
					/>
					<AggregatedFailureCause row={account} tenantId={tenantId} />
				</div>
			),
		};
	};
