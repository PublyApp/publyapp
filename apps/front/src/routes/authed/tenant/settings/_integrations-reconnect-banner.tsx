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

/** Only a row the list resolved as native: an imported account would open a
 * native reconnect drawer that cannot fix it, and one the list has not loaded
 * yet (first load, or past its first page) is not known to be native. */
const isNative = (rows: SocialAccountRow[], accountId: string): boolean =>
	rows.find((row) => row.id === accountId)?.deliveryRoute === 'native';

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
