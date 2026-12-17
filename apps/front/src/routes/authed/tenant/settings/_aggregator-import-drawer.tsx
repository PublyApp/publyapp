import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import QueryDisplay from '~/components/query-display';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Checkbox } from '~/components/ui/checkbox';
import {
	Drawer,
	DrawerBody,
	DrawerContent,
	DrawerDescription,
	DrawerFooter,
	DrawerHeader,
	DrawerTitle,
} from '~/components/ui/drawer';
import { useResponseMessageTranslator } from '~/lib/i18n/use-response-message-translator';
import {
	type AggregatorAccountRow,
	type AggregatorRow,
	toAggregatorAccountRows,
	useAggregatorAccountsQuery,
	useImportAggregatorAccountsMutation,
} from '~/lib/query/aggregators';
import { socialAccountFailureReason } from '~/lib/social-accounts/failure-reason';
import { cn } from '~/lib/utils';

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

const failureKey = (error: unknown): string | undefined => {
	const failure = toApiFailure(error);

	return failure.kind === 'problem' ? failure.translationKey : undefined;
};

/** The API's own aggregator answers (key refused, aggregator unreachable) are
 * the only failures this drawer words itself; anything else (offline, 403,
 * 500) keeps the shared, translated error state. */
const isAggregatorFailure = (error: unknown): boolean =>
	AGGREGATOR_KEYS.has(failureKey(error) ?? '');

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
	const unreachable = failureKey(error) === UNREACHABLE_KEY;

	return (
		<div
			className="space-y-2 text-sm text-destructive"
			role="alert"
			data-testid="aggregator-import-error"
		>
			<p>
				{unreachable
					? t('common:aggregator-accounts-unreachable', { name })
					: getFailureMessage(toApiFailure(error), {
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

/** What a row can still do: only an `importable` one can be ticked. */
type RowKind = 'importable' | 'unsupported' | 'imported';

const rowKindOf = (row: AggregatorAccountRow): RowKind => {
	if (row.alreadyImported) {
		return 'imported';
	}
	return row.supported ? 'importable' : 'unsupported';
};

/** The ticked ids. `null` where nothing can be imported (read-only members). */
type Selection = {
	has: (id: string) => boolean;
	toggle: (id: string) => void;
};

const AccountRow = ({
	row,
	name,
	selection,
}: {
	row: AggregatorAccountRow;
	/** The aggregator's name, for the sentences that name it. */
	name: string;
	selection: Selection | null;
}) => {
	const { t } = useTranslation(['settings']);
	const kind = rowKindOf(row);
	const label = row.handle || row.id;
	const reason = socialAccountFailureReason(row.failureReason);

	return (
		<li
			data-testid={`aggregator-account-${row.id}`}
			aria-disabled={kind === 'importable' ? undefined : true}
			className={cn(
				'flex items-start gap-3',
				kind === 'unsupported' && 'opacity-60',
			)}
		>
			{selection ? (
				<Checkbox
					aria-label={t('aggregator-import-select', { handle: label })}
					data-testid={`aggregator-account-select-${row.id}`}
					checked={selection.has(row.id)}
					disabled={kind !== 'importable'}
					onCheckedChange={() => selection.toggle(row.id)}
					className="mt-1"
				/>
			) : null}
			<div className="min-w-0 flex-1 space-y-1">
				<p className="truncate font-medium">{label}</p>
				<p className="text-muted-foreground text-sm">
					{providerLabel(row.provider, t)}
				</p>
				{kind === 'unsupported' ? (
					<p className="text-muted-foreground text-sm">
						{t('aggregator-import-unsupported')}
					</p>
				) : null}
				{reason ? (
					<p
						className="text-muted-foreground text-sm"
						data-testid={`aggregator-account-health-${row.id}`}
					>
						{t(reason.sentenceKey, { name })}
					</p>
				) : null}
			</div>
			{kind === 'imported' ? (
				<Badge variant="secondary">
					{t('aggregator-import-already-imported')}
				</Badge>
			) : null}
		</li>
	);
};

const AggregatorAccountList = ({
	rows,
	name,
	selection,
}: {
	rows: AggregatorAccountRow[];
	name: string;
	selection: Selection | null;
}) => (
	<ul className="space-y-3">
		{rows.map((row) => (
			<AccountRow key={row.id} row={row} name={name} selection={selection} />
		))}
	</ul>
);

const NO_SELECTION: ReadonlySet<string> = new Set();

/** « Importer des comptes »; read-only « Voir les comptes » without `canImport`. */
export const AggregatorImportDrawer = ({
	aggregator,
	tenantId,
	canImport,
	onOpenChange,
}: {
	/** The aggregator to list; `null` keeps the drawer closed. */
	aggregator: AggregatorRow | null;
	tenantId: string;
	canImport: boolean;
	onOpenChange: (open: boolean) => void;
}) => {
	const { t } = useTranslation(['settings']);
	const name = aggregator?.displayName ?? '';
	const [selected, setSelected] = useState(NO_SELECTION);
	const importMutation = useImportAggregatorAccountsMutation();
	// preload-exempt: click-opened drawer, its aggregator kind is the user's choice
	const query = useAggregatorAccountsQuery({
		tenantId,
		kind: aggregator?.kind ?? '',
		enabled: aggregator !== null,
	});
	const rows = toAggregatorAccountRows(query.data);
	// A ticked page that left the list is neither counted nor sent.
	const chosen = rows.filter(
		(row) => selected.has(row.id) && rowKindOf(row) === 'importable',
	);
	const selection: Selection | null = canImport
		? {
				has: (id) => selected.has(id),
				toggle: (id) => {
					const next = new Set(selected);
					if (!next.delete(id)) {
						next.add(id);
					}
					setSelected(next);
				},
			}
		: null;

	return (
		<Drawer
			open={aggregator !== null}
			onOpenChange={(open) => {
				if (!open) {
					setSelected(NO_SELECTION);
					onOpenChange(false);
				}
			}}
		>
			<DrawerContent data-testid="aggregator-import-drawer">
				<DrawerHeader>
					<DrawerTitle>
						{canImport
							? t('aggregator-import-title')
							: t('aggregator-accounts-title', { name })}
					</DrawerTitle>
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
							<AggregatorAccountList
								rows={toAggregatorAccountRows(data)}
								name={name}
								selection={selection}
							/>
						)}
					</QueryDisplay>
				</DrawerBody>
				{canImport && aggregator ? (
					<DrawerFooter>
						<Button
							data-testid="aggregator-import-submit"
							loading={importMutation.isPending}
							disabled={chosen.length === 0}
							onClick={() =>
								importMutation.mutate(
									{
										tenantId,
										kind: aggregator.kind,
										accounts: chosen.map((row) => ({
											id: row.id,
											label: row.handle || row.id,
										})),
										aggregatorName: name,
									},
									{ onSuccess: () => setSelected(NO_SELECTION) },
								)
							}
						>
							{t('aggregator-import-submit', { count: chosen.length })}
						</Button>
					</DrawerFooter>
				) : null}
			</DrawerContent>
		</Drawer>
	);
};
