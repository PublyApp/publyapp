import { IconEye, IconPlugOff, IconRefresh } from '@tabler/icons-react';
import { DataTableRowActions } from '~/components/table/row-actions';
import { DropdownMenuItem } from '~/components/ui/dropdown-menu';
import { providerHasVisibility } from '~/lib/providers/provider-descriptors';
import {
	isBrokenAggregated,
	type SocialAccountRow,
} from '~/lib/query/social-accounts';

import { ResyncAccountItem } from './_aggregator-account-recovery';
import { AggregatorByKind } from './_aggregator-delivery';

/** What the row menu needs, shared by the table column and the phone card. */
export type AccountActionsContext = {
	t: (key: string, options?: Record<string, unknown>) => string;
	disabledProviders: ReadonlySet<string>;
	tenantId: string;
	onReconnect: (account: SocialAccountRow) => void;
	onVisibility: (account: SocialAccountRow) => void;
	onDisconnect: (account: SocialAccountRow) => void;
};

/** A native row reconnects through its own drawer; an imported one, once
 * broken, re-syncs from its aggregator and never opens those drawers. */
const reconnectAction = (
	row: SocialAccountRow,
	{ tenantId, onReconnect, t }: AccountActionsContext,
) => {
	if (row.deliveryRoute === 'aggregator') {
		if (!isBrokenAggregated(row)) {
			return null;
		}

		return (
			<AggregatorByKind tenantId={tenantId} kind={row.aggregatorKind ?? ''}>
				{(aggregator) => (
					<ResyncAccountItem
						row={row}
						tenantId={tenantId}
						aggregatorName={aggregator.displayName}
					/>
				)}
			</AggregatorByKind>
		);
	}

	return (
		<DropdownMenuItem onClick={() => onReconnect(row)}>
			<IconRefresh />
			{t('settings:reconnect')}
		</DropdownMenuItem>
	);
};

/** The row menu of a connected account: reconnect, visibility, disconnect. */
export const AccountRowActions = ({
	account,
	context,
}: {
	account: SocialAccountRow;
	context: AccountActionsContext;
}) => {
	const { t, disabledProviders, onVisibility, onDisconnect } = context;

	return (
		<DataTableRowActions
			ariaLabel={t('common:actions-for', { name: account.displayHandle })}
			testId={`social-account-actions-${account.id}`}
		>
			{disabledProviders.has(account.provider)
				? null
				: reconnectAction(account, context)}
			{providerHasVisibility(account.provider) ? (
				<DropdownMenuItem onClick={() => onVisibility(account)}>
					<IconEye />
					{t('settings:visibility-action')}
				</DropdownMenuItem>
			) : null}
			<DropdownMenuItem
				variant="destructive"
				onClick={() => onDisconnect(account)}
			>
				<IconPlugOff />
				{t('settings:disconnect')}
			</DropdownMenuItem>
		</DataTableRowActions>
	);
};
