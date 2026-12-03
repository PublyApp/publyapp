import { useTranslation } from 'react-i18next';
import QueryDisplay from '~/components/query-display';
import { Badge } from '~/components/ui/badge';
import {
	Drawer,
	DrawerBody,
	DrawerContent,
	DrawerDescription,
	DrawerHeader,
	DrawerTitle,
} from '~/components/ui/drawer';
import { StateSurface } from '~/components/ui/state-surface';
import {
	type AggregatorAccountRow,
	type AggregatorRow,
	toAggregatorAccountRows,
	useAggregatorAccountsQuery,
} from '~/lib/query/aggregators';

import { providerLabel } from './_provider-label';

const AggregatorAccountList = ({ rows }: { rows: AggregatorAccountRow[] }) => {
	const { t } = useTranslation(['settings']);

	return (
		<ul className="space-y-3">
			{rows.map((row) => (
				<li
					key={row.id}
					data-testid={`aggregator-account-${row.id}`}
					aria-disabled={row.supported ? undefined : true}
					className={
						row.supported
							? 'flex items-start justify-between gap-3'
							: 'flex items-start justify-between gap-3 opacity-60'
					}
				>
					<div className="min-w-0 space-y-1">
						<p className="truncate font-medium">{row.handle || row.id}</p>
						<p className="text-muted-foreground text-sm">
							{providerLabel(row.provider, t)}
						</p>
						{row.supported ? null : (
							<p className="text-muted-foreground text-sm">
								{t('aggregator-import-unsupported')}
							</p>
						)}
					</div>
					{row.alreadyImported ? (
						<Badge variant="secondary">
							{t('aggregator-import-already-imported')}
						</Badge>
					) : null}
				</li>
			))}
		</ul>
	);
};

/** The « Importer depuis {aggregator} » listing: every account the aggregator
 * returns, unsupported ones disabled with their reason. Slice 2 has no import
 * action, so this drawer only reads; the import itself arrives with the first
 * publishable platform. */
export const AggregatorImportDrawer = ({
	aggregator,
	tenantId,
	onOpenChange,
}: {
	/** The aggregator to list; `null` keeps the drawer closed. */
	aggregator: AggregatorRow | null;
	tenantId: string;
	onOpenChange: (open: boolean) => void;
}) => {
	const { t } = useTranslation(['settings']);
	const name = aggregator?.displayName ?? '';
	// preload-exempt: click-opened drawer, its aggregator kind is the user's choice
	const query = useAggregatorAccountsQuery({
		tenantId,
		kind: aggregator?.kind ?? '',
		enabled: aggregator !== null,
	});

	return (
		<Drawer
			open={aggregator !== null}
			onOpenChange={(open) => {
				if (!open) {
					onOpenChange(false);
				}
			}}
		>
			<DrawerContent data-testid="aggregator-import-drawer">
				<DrawerHeader>
					<DrawerTitle>{t('aggregator-import', { name })}</DrawerTitle>
					<DrawerDescription>
						{t('aggregator-import-description', { name })}
					</DrawerDescription>
				</DrawerHeader>
				<DrawerBody>
					<p className="text-muted-foreground text-sm">
						{t('aggregator-import-billing-note', { name })}
					</p>
					<QueryDisplay
						query={query}
						isEmpty={(data) => toAggregatorAccountRows(data).length === 0}
						EmptySlot={
							<StateSurface
								title={t('aggregator-import-empty', { name })}
								testId="aggregator-import-empty"
							/>
						}
					>
						{({ data }) => (
							<AggregatorAccountList rows={toAggregatorAccountRows(data)} />
						)}
					</QueryDisplay>
				</DrawerBody>
			</DrawerContent>
		</Drawer>
	);
};
