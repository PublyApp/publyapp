import { Badge } from '~/components/ui/badge';

import { AggregatorByKind } from './_aggregator-delivery';
import { providerLabel } from './_provider-label';

/** The network of a connected account and, for an aggregated one, its
 * « via {name} » badge. Two places show it: the network column and, below 768
 * px where that column is hidden, the line under the account name. */
export const AccountNetwork = ({
	provider,
	aggregatorKind,
	tenantId,
	t,
}: {
	provider: string;
	aggregatorKind: string | null;
	tenantId: string;
	t: (key: string, options?: Record<string, unknown>) => string;
}) => (
	<>
		<span>{providerLabel(provider, t)}</span>
		{aggregatorKind === null ? null : (
			<AggregatorByKind tenantId={tenantId} kind={aggregatorKind}>
				{(aggregator) => (
					<Badge variant="secondary">
						{t('settings:via-aggregator', { name: aggregator.displayName })}
					</Badge>
				)}
			</AggregatorByKind>
		)}
	</>
);
