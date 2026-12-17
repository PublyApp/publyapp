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
	onReconnect: (account: SocialAccountRow) => void;
};

/** Aggregated accounts are left out of this banner: their button would open a
 * native reconnect drawer. They re-sync from their row in the table below. */
const isNative = (rows: SocialAccountRow[], accountId: string): boolean =>
	rows.find((row) => row.id === accountId)?.deliveryRoute !== 'aggregator';

/** The needs-reconnect banner wiring: its own query branch and route lookup,
 * kept out of the page so each component owns one responsibility. */
export const IntegrationsReconnectBanner = ({
	query,
	accounts,
	rows,
	hasManagePermission,
	onReconnect,
}: IntegrationsReconnectBannerProps) => (
	<QueryDisplay query={query} variant="discreet">
		{() => (
			<ReconnectBanner
				accounts={accounts.filter((account) => isNative(rows, account.id))}
				hasManagePermission={hasManagePermission}
				onReconnect={(accountId) => {
					const account = rows.find((row) => row.id === accountId);
					if (!account) {
						return;
					}
					onReconnect(account);
				}}
			/>
		)}
	</QueryDisplay>
);
