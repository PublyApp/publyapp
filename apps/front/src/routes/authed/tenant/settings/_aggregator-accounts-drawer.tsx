import { useTranslation } from 'react-i18next';
import QueryDisplay from '~/components/query-display';
import { Button } from '~/components/ui/button';
import {
	Drawer,
	DrawerBody,
	DrawerContent,
	DrawerDescription,
	DrawerHeader,
	DrawerTitle,
} from '~/components/ui/drawer';
import { PersonAvatar } from '~/components/ui/person-avatar';
import { useResponseMessageTranslator } from '~/lib/i18n/use-response-message-translator';
import {
	type AggregatorRow,
	toAggregatorAccountRows,
	useAggregatorAccountsQuery,
} from '~/lib/query/aggregators';

import {
	accountDetail,
	namesOf,
	aggregatorFailureText,
	isAggregatorFailure,
} from './_aggregator-account-text';

/** Each account with the name the panel gives it (two with the same name carry the end of their id). */
const rows = (data: Parameters<typeof toAggregatorAccountRows>[0]) => {
	const accounts = toAggregatorAccountRows(data);
	const nameOf = namesOf(accounts);

	return accounts.map((row) => ({ row, label: nameOf(row) }));
};

/** « Voir les comptes »: the accounts the aggregator lists, for a member who
 * cannot import them. The add panel has no read-only mode, so this plain list
 * stays for them: no choice, no footer. */
export const AggregatorAccountsDrawer = ({
	aggregator,
	tenantId,
	onOpenChange,
}: {
	/** The aggregator to list; `null` keeps the drawer closed. */
	aggregator: AggregatorRow | null;
	tenantId: string;
	onOpenChange: (open: boolean) => void;
}) => {
	const { t } = useTranslation(['settings', 'common']);
	const translate = useResponseMessageTranslator();
	const name = aggregator?.displayName ?? '';
	// preload-exempt: click-opened drawer, its aggregator kind is the user's choice
	const query = useAggregatorAccountsQuery({
		tenantId,
		kind: aggregator?.kind ?? '',
		enabled: aggregator !== null,
	});

	return (
		<Drawer open={aggregator !== null} onOpenChange={onOpenChange}>
			<DrawerContent data-testid="aggregator-accounts-drawer">
				<DrawerHeader>
					<DrawerTitle>{t('aggregator-accounts-title', { name })}</DrawerTitle>
					<DrawerDescription>
						{t('aggregator-import-description', { name })}
					</DrawerDescription>
				</DrawerHeader>
				<DrawerBody>
					<QueryDisplay
						query={query}
						ErrorSlot={
							isAggregatorFailure(query.error) ? (
								<div
									className="space-y-2 text-sm text-destructive"
									role="alert"
									data-testid="aggregator-import-error"
								>
									<p>
										{aggregatorFailureText(query.error, name, t, translate)}
									</p>
									<Button
										variant="outline"
										size="sm"
										type="button"
										onClick={() => void query.refetch()}
									>
										{t('common:try-again')}
									</Button>
								</div>
							) : undefined
						}
						isEmpty={(data) => toAggregatorAccountRows(data).length === 0}
						EmptySlot={
							<p className="text-muted-foreground text-sm">
								{t('aggregator-import-empty', { name })}
							</p>
						}
					>
						{({ data }) => (
							<ul className="space-y-3">
								{rows(data).map(({ row, label }) => (
									<li
										key={row.id}
										data-testid={`aggregator-account-${row.id}`}
										className="flex items-center gap-3"
									>
										<PersonAvatar name={row.handle || row.id} size="sm" />
										<div className="min-w-0 flex-1">
											<p className="truncate font-medium">{label}</p>
											<p className="text-muted-foreground text-sm">
												{accountDetail(row, t)}
											</p>
										</div>
									</li>
								))}
							</ul>
						)}
					</QueryDisplay>
				</DrawerBody>
			</DrawerContent>
		</Drawer>
	);
};
