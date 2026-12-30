import type { AddPanelSearchResult } from '@radandevist/radan-ui/add-panel';
import { useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
	ADD_ITEMS_LIMIT,
	AddItemsDrawer,
} from '~/components/add-panel/add-items-drawer';
import type { AddItemsWords } from '~/components/add-panel/add-items-panel';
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

const useImportWords = (name: string): AddItemsWords => {
	const { t } = useTranslation(['common', 'settings']);
	const named = { name };

	return {
		title: t('settings:aggregator-import-title'),
		description: t('settings:aggregator-import-description', named),
		searchLabel: t('import-accounts-search-label'),
		searchPlaceholder: t('import-accounts-search-placeholder'),
		loading: t('import-accounts-loading'),
		empty: t('settings:aggregator-import-empty', named),
		noResult: t('import-accounts-no-result'),
		removeLabel: (item) => t('import-accounts-remove', { name: item }),
		announce: (count) => t('import-accounts-chosen', { count }),
		itemLabel: (item) =>
			[
				item.name,
				item.detail,
				item.present && t('settings:aggregator-import-already-imported'),
			]
				.filter(Boolean)
				.join(', '),
		caption: (shown, total) =>
			shown >= total
				? t('import-accounts-all', { count: total })
				: t('import-accounts-caption', { count: shown, total }),
		resultsCaption: (count) => t('import-accounts-found', { count }),
		moreHint: (count) => t('import-accounts-more', { count }),
		partlyRefused: (added, refused) =>
			t('import-accounts-partly-refused', { added, refused }),
		addLabel: (count) => t('import-accounts-add', { count }),
		confirmTitle: (count) =>
			t('import-accounts-confirm-title', { count, ...named }),
		confirmDescription: () =>
			t('settings:aggregator-import-billing-note', named),
		confirmLabel: (count) => t('import-accounts-add', { count }),
		failedSome: (count) => t('import-accounts-save-failed-some', { count }),
		leaveDescription: (count) =>
			t('import-accounts-leave-description', { count }),
	};
};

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
	const { t } = useTranslation(['common', 'settings']);
	const queryClient = useQueryClient();
	const importAccounts = useImportAggregatorAccountsMutation();
	const name = aggregator?.displayName ?? '';
	const words = useImportWords(name);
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
		const rows = toAggregatorAccountRows(answer)
			.filter((row) => row.supported)
			.map((row) => ({
				id: row.id,
				name: row.handle || row.id,
				detail: providerLabel(row.provider, t),
				present: row.alreadyImported,
			}))
			.filter((item) => plain(`${item.name} ${item.detail}`).includes(needle));
		for (const item of rows) {
			labels.current.set(item.id, item.name);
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
			words={words}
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
