import { IconRefresh } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { DropdownMenuItem } from '~/components/ui/dropdown-menu';
import {
	useIsResyncing,
	useResyncAggregatorAccountMutation,
} from '~/lib/query/aggregators';
import {
	isBrokenAggregated,
	type SocialAccountRow,
} from '~/lib/query/social-accounts';

/** « Re-synchroniser »: re-importing the one account refreshes it and clears the
 * failure when the aggregator still lists it. An aggregated account never
 * opens a native reconnect drawer: there is no app password to paste. */
export const ResyncAccountItem = ({
	row,
	tenantId,
	aggregatorName,
}: {
	row: SocialAccountRow;
	tenantId: string;
	/** Named in the toast when the aggregator cannot be reached. */
	aggregatorName: string;
}) => {
	const { t } = useTranslation(['settings']);
	const resync = useResyncAggregatorAccountMutation();
	const { aggregatorKind, aggregatorAccountId } = row;
	// Read from the mutation cache, not from `resync`: this item unmounts with
	// its menu, and a reopened menu must still show the request and refuse a
	// second one.
	const busy = useIsResyncing(aggregatorAccountId ?? '');

	if (!aggregatorKind || !aggregatorAccountId) {
		return null;
	}

	return (
		<DropdownMenuItem
			data-testid={`resync-${row.id}`}
			// The menu closes at once, so nothing moves under the pointer when the
			// answer comes; until Zernio answers (up to 30 s) the item stays busy.
			disabled={busy}
			onClick={() =>
				resync.mutate({
					tenantId,
					kind: aggregatorKind,
					accounts: [{ id: aggregatorAccountId, label: row.displayHandle }],
					aggregatorName,
				})
			}
		>
			<IconRefresh />
			{busy ? t('aggregator-resyncing') : t('aggregator-resync')}
		</DropdownMenuItem>
	);
};

/** The aggregator's own cause for a broken imported account, on the page where
 * the owner can act on it. */
export const AggregatedFailureCause = ({ row }: { row: SocialAccountRow }) =>
	isBrokenAggregated(row) && row.lastError ? (
		<span
			className="text-muted-foreground block text-xs whitespace-normal"
			data-testid={`failure-cause-${row.id}`}
		>
			{row.lastError}
		</span>
	) : null;
