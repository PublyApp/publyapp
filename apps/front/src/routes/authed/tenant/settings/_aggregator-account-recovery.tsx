import { IconRefresh } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { DropdownMenuItem } from '~/components/ui/dropdown-menu';
import { useImportAggregatorAccountsMutation } from '~/lib/query/aggregators';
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
	const importMutation = useImportAggregatorAccountsMutation();
	const { aggregatorKind, aggregatorAccountId } = row;

	if (!aggregatorKind || !aggregatorAccountId) {
		return null;
	}

	return (
		<DropdownMenuItem
			data-testid={`resync-${row.id}`}
			onClick={() =>
				importMutation.mutate({
					tenantId,
					kind: aggregatorKind,
					accountIds: [aggregatorAccountId],
					aggregatorName,
				})
			}
		>
			<IconRefresh />
			{t('aggregator-resync')}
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
