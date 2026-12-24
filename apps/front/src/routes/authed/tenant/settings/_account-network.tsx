import { Badge } from '~/components/ui/badge';
import type { SocialAccountRow } from '~/lib/query/social-accounts';

import { AggregatorByKind } from './_aggregator-delivery';
import { providerLabel } from './_provider-label';

/** The network of a connected account and, for an aggregated one, its
 * « via {name} » badge. Two places show it: the network column and, below 768
 * px where that column is hidden, the line under the account name. */
export const AccountNetwork = ({
	account,
	tenantId,
	t,
}: {
	account: Pick<
		SocialAccountRow,
		'provider' | 'deliveryRoute' | 'aggregatorKind'
	>;
	tenantId: string;
	t: (key: string, options?: Record<string, unknown>) => string;
}) => (
	<>
		<span>{providerLabel(account.provider, t)}</span>
		{account.deliveryRoute === 'aggregator' && account.aggregatorKind ? (
			<AggregatorByKind tenantId={tenantId} kind={account.aggregatorKind}>
				{(aggregator) => (
					<Badge variant="secondary">
						{t('settings:via-aggregator', { name: aggregator.displayName })}
					</Badge>
				)}
			</AggregatorByKind>
		) : null}
	</>
);
