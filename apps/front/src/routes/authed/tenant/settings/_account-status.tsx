import type { SocialAccountRow } from '~/lib/query/social-accounts';

import { AggregatedFailureCause } from './_aggregator-account-recovery';
import { IntegrationsStatusPill } from './_integrations-status-pill';

/** Status pill and failure cause, in the column and folded under the name. */
export const AccountStatus = ({ row }: { row: SocialAccountRow }) => (
	<>
		<IntegrationsStatusPill row={row} />
		<AggregatedFailureCause row={row} />
	</>
);
