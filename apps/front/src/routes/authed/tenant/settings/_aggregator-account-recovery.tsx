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

/** « Re-synchroniser »: re-imports the one account; never a native drawer. */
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
	// From the mutation cache: this item unmounts with its menu.
	const busy = useIsResyncing(aggregatorAccountId ?? '');

	if (!aggregatorKind || !aggregatorAccountId) {
		return null;
	}

	return (
		<DropdownMenuItem
			data-testid={`resync-${row.id}`}
			// The menu closes at once; the item stays busy until Zernio answers.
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

export const AggregatedFailureCause = ({ row }: { row: SocialAccountRow }) =>
	isBrokenAggregated(row) && row.lastError ? (
		<span
			className="text-muted-foreground block basis-full text-xs whitespace-normal"
			data-testid={`failure-cause-${row.id}`}
		>
			{row.lastError}
		</span>
	) : null;
