import QueryDisplay, {
	type QueryDisplayQuery,
} from '~/components/query-display';
import { ReconnectBanner } from '~/components/social-accounts/reconnect-banner';
import type { NeedsReconnectAccounts } from '~/lib/query/needs-reconnect-accounts';
import type { SocialAccountRow } from '~/lib/query/social-accounts';

type IntegrationsReconnectBannerProps = {
	query: QueryDisplayQuery;
	accounts: NeedsReconnectAccounts;
	/** The list rows the banner ids resolve against, for their delivery route. */
	rows: SocialAccountRow[];
	hasManagePermission: boolean;
	/** An aggregated account recovers through its aggregator listing. */
	onImport: (kind: string) => void;
	onReconnect: (account: SocialAccountRow) => void;
};

/** The needs-reconnect banner wiring: its own query branch and route lookup,
 * kept out of the page so each component owns one responsibility. */
export const IntegrationsReconnectBanner = ({
	query,
	accounts,
	rows,
	hasManagePermission,
	onImport,
	onReconnect,
}: IntegrationsReconnectBannerProps) => (
	<QueryDisplay query={query} variant="discreet">
		{() => (
			<ReconnectBanner
				accounts={accounts}
				hasManagePermission={hasManagePermission}
				onReconnect={(accountId) => {
					const account = rows.find((row) => row.id === accountId);
					if (!account) {
						return;
					}
					if (account.deliveryRoute === 'aggregator') {
						if (account.aggregatorKind) {
							onImport(account.aggregatorKind);
						}
						return;
					}
					onReconnect(account);
				}}
			/>
		)}
	</QueryDisplay>
);
