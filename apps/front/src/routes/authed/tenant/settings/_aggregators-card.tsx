import { IconPlugConnected } from '@tabler/icons-react';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAddPeopleFlow } from '~/components/add-panel/use-add-people-flow';
import QueryDisplay, {
	type QueryDisplayQuery,
} from '~/components/query-display';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { StatusPill } from '~/components/ui/product-page';
import { classifyError } from '~/lib/error-kind';
import {
	type AggregatorRow,
	toAggregatorRows,
	useAggregatorsQuery,
	useTestAggregatorKeyMutation,
} from '~/lib/query/aggregators';

import { AggregatorAccountsDrawer } from './_aggregator-accounts-drawer';
import { AggregatorImportDrawer } from './_aggregator-import-drawer';
import { AggregatorKeyDrawer } from './_aggregator-key-drawer';
import { RemoveAggregatorKeyDialog } from './_remove-aggregator-key-dialog';

/** The row's action cluster. Its own component keeps the row shell free of the
 * permission and connection branches that used to crowd one function. */
const AggregatorRowActions = ({
	row,
	canManage,
	tenantId,
	onSetKey,
	onImport,
	onRemoveKey,
}: {
	row: AggregatorRow;
	canManage: boolean;
	tenantId: string;
	onSetKey: (row: AggregatorRow) => void;
	onImport: (row: AggregatorRow) => void;
	onRemoveKey: (row: AggregatorRow) => void;
}) => {
	const { t } = useTranslation(['settings']);
	const testMutation = useTestAggregatorKeyMutation();
	const { connection } = row;

	if (!canManage) {
		if (!connection?.isActive) {
			return null;
		}

		return (
			<Button variant="outline" onClick={() => onImport(row)}>
				{t('aggregator-view-accounts')}
			</Button>
		);
	}

	return (
		<div className="flex flex-wrap gap-2">
			<Button
				variant={connection ? 'outline' : 'default'}
				onClick={() => onSetKey(row)}
			>
				<IconPlugConnected aria-hidden="true" className="size-4" />
				{connection
					? t('aggregator-update-key')
					: t('aggregator-connect', { name: row.displayName })}
			</Button>
			{connection?.isActive ? (
				<Button variant="outline" onClick={() => onImport(row)}>
					{t('aggregator-import-title')}
				</Button>
			) : null}
			{connection ? (
				<>
					<Button
						variant="outline"
						loading={testMutation.isPending}
						onClick={() => testMutation.mutate({ tenantId, kind: row.kind })}
					>
						{t('aggregator-test-key')}
					</Button>
					<Button variant="outline" onClick={() => onRemoveKey(row)}>
						{t('aggregator-remove-key')}
					</Button>
				</>
			) : null}
		</div>
	);
};

const AggregatorRowView = ({
	row,
	canManage,
	tenantId,
	onSetKey,
	onImport,
	onRemoveKey,
}: {
	row: AggregatorRow;
	canManage: boolean;
	tenantId: string;
	onSetKey: (row: AggregatorRow) => void;
	onImport: (row: AggregatorRow) => void;
	onRemoveKey: (row: AggregatorRow) => void;
}) => {
	const { t } = useTranslation(['settings']);
	const { connection } = row;

	return (
		<li
			className="flex flex-wrap items-center justify-between gap-3"
			data-testid={`aggregator-${row.kind}`}
		>
			<div className="flex flex-col items-start gap-1">
				<p className="font-medium">{row.displayName}</p>
				{connection ? (
					<>
						<StatusPill tone={connection.isActive ? 'success' : 'warning'}>
							{t(
								connection.isActive
									? 'aggregator-status-active'
									: 'aggregator-status-invalid',
							)}
						</StatusPill>
						<p className="text-muted-foreground text-sm">
							{t('aggregator-key-hint', { hint: connection.keyHint })}
						</p>
						{connection.lastError ? (
							<p role="alert" className="text-destructive text-sm">
								{connection.lastError}
							</p>
						) : null}
						{connection.isActive && !connection.reportsResults ? (
							<p className="text-muted-foreground max-w-prose text-sm">
								{t('aggregator-reports-off', { name: row.displayName })}{' '}
								{t(
									connection.reportsFailureKey ??
										'aggregator-reports-not-set-up',
									{ name: row.displayName },
								)}
							</p>
						) : null}
					</>
				) : (
					<p className="text-muted-foreground text-sm">
						{t('aggregator-not-connected')}
					</p>
				)}
			</div>
			<AggregatorRowActions
				row={row}
				canManage={canManage}
				tenantId={tenantId}
				onSetKey={onSetKey}
				onImport={onImport}
				onRemoveKey={onRemoveKey}
			/>
		</li>
	);
};

const AggregatorsShell = ({ children }: { children: ReactNode }) => {
	const { t } = useTranslation(['settings']);

	return (
		<Card data-testid="tenant-settings-aggregators">
			<CardHeader>
				<CardTitle>{t('aggregators-title')}</CardTitle>
			</CardHeader>
			<CardContent>{children}</CardContent>
		</Card>
	);
};

/** Loading and error states keep the card's chrome, except for a member refused
 * the list (no social-accounts verb): for them the card is simply absent, like
 * the actions of a read-only holder. */
const AggregatorsError = ({
	error,
	query,
}: {
	error: unknown;
	query: QueryDisplayQuery;
}) =>
	classifyError(error, true) === 'forbidden' ? null : (
		<AggregatorsShell>
			<QueryDisplay query={query} forceRender="error" />
		</AggregatorsShell>
	);

/** Aggregator keys on Integrations: generic, one row per aggregator the API
 * lists, key hint only. Nothing here names a specific aggregator. */
export const AggregatorsCard = ({
	tenantId,
	canManage,
	importKind,
	onImportChange,
}: {
	tenantId: string;
	canManage: boolean;
	/** The kind of the service whose accounts are open, from the address; `null` when none. */
	importKind: string | null;
	onImportChange: (kind: string | null) => void;
}) => {
	const query = useAggregatorsQuery({ tenantId });
	const [editing, setEditing] = useState<AggregatorRow | null>(null);
	// The address opens the panel only for a service that is ready (its key is valid).
	const importing =
		toAggregatorRows(query.data).find(
			(row) => row.kind === importKind && row.connection?.isActive,
		) ?? null;
	const importFlow = useAddPeopleFlow({
		canAssign: canManage,
		isFlagOn: importing !== null,
		onOpenChange: (isOpen) => {
			if (!isOpen) {
				onImportChange(null);
			}
		},
	});
	const [removing, setRemoving] = useState<AggregatorRow | null>(null);

	return (
		<QueryDisplay
			query={query}
			ErrorSlot={AggregatorsError}
			LoadingSlot={
				<AggregatorsShell>
					<QueryDisplay query={query} forceRender="loading" />
				</AggregatorsShell>
			}
		>
			{({ data }) => {
				const rows = toAggregatorRows(data);

				return (
					<AggregatorsShell>
						<ul className="space-y-4">
							{rows.map((row) => (
								<AggregatorRowView
									key={row.kind}
									row={row}
									canManage={canManage}
									tenantId={tenantId}
									onSetKey={setEditing}
									onImport={(row) => onImportChange(row.kind)}
									onRemoveKey={setRemoving}
								/>
							))}
						</ul>
						<AggregatorKeyDrawer
							aggregator={editing}
							tenantId={tenantId}
							onOpenChange={(open) => {
								if (!open) {
									setEditing(null);
								}
							}}
						/>
						{canManage ? (
							<AggregatorImportDrawer
								aggregator={importing}
								tenantId={tenantId}
								flow={importFlow}
								onSessionExpired={() => onImportChange(null)}
							/>
						) : (
							<AggregatorAccountsDrawer
								aggregator={importing}
								tenantId={tenantId}
								onOpenChange={(open) => {
									if (!open) {
										onImportChange(null);
									}
								}}
							/>
						)}
						<RemoveAggregatorKeyDialog
							aggregator={removing}
							tenantId={tenantId}
							onOpenChange={(open) => {
								if (!open) {
									setRemoving(null);
								}
							}}
						/>
					</AggregatorsShell>
				);
			}}
		</QueryDisplay>
	);
};
