import type { ReactNode } from 'react';
import QueryDisplay from '~/components/query-display';
import {
	type AggregatorRow,
	toAggregatorRows,
	useAggregatorsQuery,
} from '~/lib/query/aggregators';

/**
 * Resolves the aggregator behind an account through GET /aggregators, then
 * hands it to the caller's render prop. Nothing renders until the name is
 * known: a wrong or invented « via … » label would be worse than none.
 */
export const AggregatorByKind = ({
	tenantId,
	kind,
	children,
}: {
	tenantId: string;
	kind: string;
	children: (aggregator: AggregatorRow) => ReactNode;
}) => {
	const query = useAggregatorsQuery({ tenantId });

	return (
		<QueryDisplay
			query={query}
			variant="discreet"
			isEmpty={(data) => toAggregatorRows(data).length === 0}
		>
			{({ data }) => {
				const aggregator = toAggregatorRows(data).find(
					(row) => row.kind === kind,
				);
				return aggregator ? children(aggregator) : null;
			}}
		</QueryDisplay>
	);
};
