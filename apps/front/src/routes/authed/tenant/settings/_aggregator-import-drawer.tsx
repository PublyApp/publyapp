import type {
	AddPanelItem,
	AddPanelSearchResult,
} from '@radandevist/radan-ui/add-panel';
import { useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { AddItemsDrawer } from '~/components/add-panel/add-items-drawer';
import { ADD_ITEMS_LIMIT } from '~/components/add-panel/add-items-panel';
import type { AddPeopleFlow } from '~/components/add-panel/use-add-people-flow';
import { BrandTile } from '~/components/ui/initials-avatar';
import {
	type AggregatorRow,
	aggregatorsApi,
	toAggregatorAccountRows,
	useImportAggregatorAccountsMutation,
} from '~/lib/query/aggregators';

import { providerLabel } from './_provider-label';

/** What the aggregator takes in one import (the API refuses more). */
const IMPORT_LIMIT = 50;
const LIST_KEPT_MS = 60_000;

const plain = (text: string) =>
	text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const matches = (item: { name: string; detail: string }, needle: string) =>
	plain(`${item.name} ${item.detail}`).includes(needle);

/** « Importer des comptes »: the accounts the aggregator lists, one import call per save. */
export const AggregatorImportDrawer = ({
	aggregator,
	tenantId,
	flow,
	onSessionExpired,
}: {
	/** The aggregator to list; `null` keeps the panel closed. */
	aggregator: AggregatorRow | null;
	tenantId: string;
	flow: AddPeopleFlow;
	onSessionExpired: () => void;
}) => {
	const { t } = useTranslation(['settings']);
	const queryClient = useQueryClient();
	const importAccounts = useImportAggregatorAccountsMutation();
	const name = aggregator?.displayName ?? '';
	// The toasts of the import name the accounts: the search keeps their labels.
	const labels = useRef(new Map<string, string>());

	const search = async (query: string): Promise<AddPanelSearchResult> => {
		// The aggregator's own list is rate-limited: typing filters the list kept here.
		const answer = await queryClient.query({
			...aggregatorsApi.accounts.getFetchOptions({
				tenantId,
				kind: aggregator?.kind ?? '',
			}),
			staleTime: LIST_KEPT_MS,
		});
		const needle = plain(query.trim());
		const rows: Pick<AddPanelItem, 'id' | 'name' | 'detail' | 'present'>[] = [];
		for (const row of toAggregatorAccountRows(answer)) {
			const item = {
				id: row.id,
				name: row.handle || row.id,
				detail: providerLabel(row.provider, t),
				present: row.alreadyImported,
			};
			if (row.supported && matches(item, needle)) {
				rows.push(item);
				labels.current.set(item.id, item.name);
			}
		}
		return {
			items: rows.slice(0, ADD_ITEMS_LIMIT).map((item) => ({
				...item,
				picture: <BrandTile name={item.name} className="size-8" />,
			})),
			total: rows.length,
		};
	};

	const assign = async (ids: string[]) => {
		await importAccounts.mutateAsync({
			tenantId,
			kind: aggregator?.kind ?? '',
			accounts: ids.map((id) => ({ id, label: labels.current.get(id) ?? id })),
			aggregatorName: name,
		});
		// The API takes all or none: a refusal rejects, and the import already told which accounts.
		return [];
	};

	return (
		<AddItemsDrawer
			kind="import-accounts"
			vars={{ aggregator: name }}
			flow={flow}
			limit={IMPORT_LIMIT}
			// The import says its own outcome (usable, to reconnect), whatever the answer.
			reportFailure={() => undefined}
			search={search}
			assign={assign}
			onSessionExpired={onSessionExpired}
		/>
	);
};
