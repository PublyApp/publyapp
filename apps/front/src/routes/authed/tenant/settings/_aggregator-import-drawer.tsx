import { useTranslation } from 'react-i18next';
import QueryDisplay from '~/components/query-display';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import {
	Drawer,
	DrawerBody,
	DrawerContent,
	DrawerDescription,
	DrawerHeader,
	DrawerTitle,
} from '~/components/ui/drawer';
import { useResponseMessageTranslator } from '~/lib/i18n/use-response-message-translator';
import {
	type AggregatorAccountRow,
	type AggregatorRow,
	toAggregatorAccountRows,
	useAggregatorAccountsQuery,
} from '~/lib/query/aggregators';

import {
	getFailureMessage,
	toApiFailure,
} from '@org/shared-ts/lib/api-failure/to-api-failure';

import { providerLabel } from './_provider-label';

const UNREACHABLE_KEY = 'provider-unreachable';
const AGGREGATOR_KEYS: ReadonlySet<string> = new Set([
	'aggregator-key-refused',
	UNREACHABLE_KEY,
]);

/** The API's own aggregator answers (key refused, aggregator unreachable) are
 * the only failures this drawer words itself; anything else (offline, 403,
 * 500) keeps the shared, translated error state. */
const isAggregatorFailure = (error: unknown): boolean => {
	const failure = toApiFailure(error);

	return (
		failure.kind === 'problem' &&
		failure.translationKey !== undefined &&
		AGGREGATOR_KEYS.has(failure.translationKey)
	);
};

/** The real cause of a failed listing: a refused key says so, an unreachable
 * aggregator names it (the shared « nothing was stored » text would mislead
 * for a read), and retry stays one tap away. */
const AccountsError = ({
	error,
	name,
	onRetry,
}: {
	error: unknown;
	name: string;
	onRetry: () => void;
}) => {
	const { t } = useTranslation(['settings', 'common']);
	const translate = useResponseMessageTranslator();
	const failure = toApiFailure(error);
	const unreachable =
		failure.kind === 'problem' && failure.translationKey === UNREACHABLE_KEY;

	return (
		<div
			className="space-y-2 text-sm text-destructive"
			role="alert"
			data-testid="aggregator-import-error"
		>
			<p>
				{unreachable
					? t('aggregator-accounts-unreachable', { name })
					: getFailureMessage(failure, {
							translate,
							fallback: t('common:an-error-occurred'),
						})}
			</p>
			<Button variant="outline" size="sm" type="button" onClick={onRetry}>
				{t('common:try-again')}
			</Button>
		</div>
	);
};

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
						{row.alreadyImported && row.supported ? null : (
							<p className="text-muted-foreground text-sm">
								{t(
									row.supported
										? 'aggregator-import-supported'
										: 'aggregator-import-unsupported',
								)}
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

/** The « Voir les comptes » listing: every account the aggregator
 * returns, unsupported ones disabled with their reason. This drawer only
 * reads: a supported account says so, and the import action is not here yet. */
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
					<DrawerTitle>{t('aggregator-accounts-title', { name })}</DrawerTitle>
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
						ErrorSlot={
							isAggregatorFailure(query.error) ? (
								<AccountsError
									error={query.error}
									name={name}
									onRetry={() => void query.refetch()}
								/>
							) : undefined
						}
						isEmpty={(data) => toAggregatorAccountRows(data).length === 0}
						EmptySlot={
							<p
								className="text-muted-foreground text-sm"
								data-testid="aggregator-import-empty"
							>
								{t('aggregator-import-empty', { name })}
							</p>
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
