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
import { socialAccountFailureReason } from '~/lib/social-accounts/failure-reason';

import { AggregatorByKind } from './_aggregator-delivery';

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

const CauseText = ({ row, text }: { row: SocialAccountRow; text: string }) => (
	<span
		className="text-muted-foreground block basis-full text-xs whitespace-normal"
		data-testid={`failure-cause-${row.id}`}
	>
		{text}
	</span>
);

export const AggregatedFailureCause = ({
	row,
	tenantId,
}: {
	row: SocialAccountRow;
	tenantId: string;
}) => {
	const { t } = useTranslation(['settings', 'social-accounts']);
	if (!isBrokenAggregated(row)) {
		return null;
	}
	// A cause we wrote ships as a code, read in the user's language and with the
	// service name the screen shows; the provider's own text is the fallback,
	// e.g. after a refused post.
	const reason = socialAccountFailureReason(row.failureReason);
	if (!reason) {
		return row.lastError ? <CauseText row={row} text={row.lastError} /> : null;
	}

	const cause = (name: string, midSentence = name) =>
		`${t(reason.sentenceKey, { name })} ${t(reason.fixKey, { name: midSentence })}`;
	// The list of services may not load: the cause shows with a neutral name
	// rather than not at all (lowercased where it falls mid-sentence).
	const neutral = t('social-accounts:reason-neutral-service-name');

	return (
		<AggregatorByKind
			tenantId={tenantId}
			kind={row.aggregatorKind ?? ''}
			fallback={
				<CauseText
					row={row}
					text={cause(
						neutral,
						neutral.charAt(0).toLowerCase() + neutral.slice(1),
					)}
				/>
			}
		>
			{({ displayName }) => <CauseText row={row} text={cause(displayName)} />}
		</AggregatorByKind>
	);
};
