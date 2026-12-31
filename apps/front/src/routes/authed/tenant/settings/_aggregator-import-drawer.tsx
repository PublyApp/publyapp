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
import { PersonAvatar } from '~/components/ui/person-avatar';
import { useResponseMessageTranslator } from '~/lib/i18n/use-response-message-translator';
import {
	type AggregatorAccountRow,
	type AggregatorRow,
	aggregatorsApi,
	toAggregatorAccountRows,
	useImportAggregatorAccountsMutation,
} from '~/lib/query/aggregators';

import {
	accountDetail,
	hasPublishProblem,
	aggregatorFailureText,
	isAggregatorFailure,
} from './_aggregator-account-text';
import { providerLabel } from './_provider-label';

/** What the aggregator takes in one import (the API refuses more). */
const IMPORT_LIMIT = 50;
const LIST_KEPT_MS = 60_000;

const isChoosable = (row: AggregatorAccountRow) =>
	row.supported && !row.alreadyImported;

const plain = (text: string) =>
	text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Two accounts can share a handle and a network, and the aggregator gives
 * nothing else to tell them apart: the end of their id does. */
const namesOf = (rows: AggregatorAccountRow[]) => {
	const seen = new Map<string, number>();
	for (const row of rows) {
		const key = `${row.provider}/${row.handle || row.id}`;
		seen.set(key, (seen.get(key) ?? 0) + 1);
	}

	return (row: AggregatorAccountRow) => {
		const label = row.handle || row.id;

		if ((seen.get(`${row.provider}/${label}`) ?? 0) > 1) {
			return `${label} (…${row.id.slice(-4)})`;
		}

		return label;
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
	const { t } = useTranslation(['settings', 'common']);
	const translate = useResponseMessageTranslator();
	const queryClient = useQueryClient();
	const importAccounts = useImportAggregatorAccountsMutation();
	const name = aggregator?.displayName ?? '';
	// The toasts of the import name the accounts: the search keeps their labels.
	const labels = useRef(new Map<string, string>());
	// The panel does not tell which accounts are chosen: the sentence is for a list that holds a problem account.
	const careful = useRef(false);

	const search = async (query: string): Promise<AddPanelSearchResult> => {
		careful.current = false;
		// The aggregator's own list is rate-limited: typing filters the list kept here.
		const answer = await queryClient.query({
			...aggregatorsApi.accounts.getFetchOptions({
				tenantId,
				kind: aggregator?.kind ?? '',
			}),
			staleTime: LIST_KEPT_MS,
		});
		const accounts = toAggregatorAccountRows(answer);
		const nameOf = namesOf(accounts);
		const needle = plain(query.trim());
		const rows: AddPanelItem[] = [];
		for (const row of accounts) {
			const label = nameOf(row);
			if (
				!plain(`${label} ${providerLabel(row.provider, t)}`).includes(needle)
			) {
				continue;
			}
			labels.current.set(row.id, label);
			if (isChoosable(row) && hasPublishProblem(row)) {
				careful.current = true;
			}
			rows.push({
				id: row.id,
				name: label,
				detail: accountDetail(row, t),
				// Greyed and not choosable: already imported (the check), or a network PublyApp cannot publish to (the « not possible » sign).
				present: row.alreadyImported,
				unavailable: !row.alreadyImported && !row.supported,
				picture: <PersonAvatar name={row.handle || row.id} size="sm" />,
			});
		}
		return { items: rows.slice(0, ADD_ITEMS_LIMIT), total: rows.length };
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
			note={t('settings:aggregator-import-billing-note', { name })}
			confirmExtra={() =>
				careful.current
					? t('common:import-accounts-confirm-warning')
					: undefined
			}
			explainSearchFailure={(error) =>
				isAggregatorFailure(error)
					? aggregatorFailureText(error, name, t, translate)
					: undefined
			}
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
