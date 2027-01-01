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
	notImportableIds,
	toAggregatorAccountRows,
	useImportAggregatorAccountsMutation,
} from '~/lib/query/aggregators';

import {
	accountDetail,
	namesOf,
	needsCare,
	hasPublishProblem,
	aggregatorFailureText,
} from './_aggregator-account-text';
import { providerLabel } from './_provider-label';

/** The code the short refusal text is keyed by (see `refusal-reason.ts`). */
const LEFT_THE_LIST = 'aggregator-account-not-importable';
/** What the aggregator takes in one import (the API refuses more). */
const IMPORT_LIMIT = 50;
const LIST_KEPT_MS = 60_000;

const isChoosable = (row: AggregatorAccountRow) =>
	row.supported && !row.alreadyImported;

const plain = (text: string) =>
	text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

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
	// The accounts of the whole list that can be chosen and have a problem: the confirmation warns about them.
	const problemIds = useRef(new Set<string>());

	const search = async (query: string): Promise<AddPanelSearchResult> => {
		// The aggregator's own list is rate-limited: typing filters the list kept here.
		const options = {
			...aggregatorsApi.accounts.getFetchOptions({
				tenantId,
				kind: aggregator?.kind ?? '',
			}),
			staleTime: LIST_KEPT_MS,
		};
		let answer;
		try {
			answer = await queryClient.query(options);
		} catch (error) {
			// A reload that fails must not take away the list already on screen.
			answer = queryClient.getQueryData(options.queryKey);
			if (!answer) {
				throw error;
			}
		}
		const accounts = toAggregatorAccountRows(answer);
		problemIds.current = new Set();
		const nameOf = namesOf(accounts);
		const needle = plain(query.trim());
		const rows: AddPanelItem[] = [];
		for (const row of accounts) {
			const label = nameOf(row);
			labels.current.set(row.id, label);
			if (isChoosable(row) && hasPublishProblem(row)) {
				problemIds.current.add(row.id);
			}
			const text = plain(`${label} ${providerLabel(row.provider, t)}`);
			if (!text.includes(needle)) {
				continue;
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

	const send = (ids: readonly string[]) =>
		importAccounts.mutateAsync({
			tenantId,
			kind: aggregator?.kind ?? '',
			accounts: ids.map((id) => ({ id, label: labels.current.get(id) ?? id })),
			aggregatorName: name,
		});

	const assign = async (
		ids: readonly string[],
	): Promise<{ id: string; reason: string }[]> => {
		try {
			await send(ids);

			return [];
		} catch (error) {
			// The API takes all or none. When it names the accounts that left the list, the
			// others go in again and the named ones are refused on their own rows.
			const gone = notImportableIds(error, ids);
			if (gone.length === 0) {
				throw error;
			}
			const left = new Set(gone);
			const rest = ids.filter((id) => !left.has(id));
			const refused = gone.map((id) => ({ id, reason: LEFT_THE_LIST }));

			// `rest` is smaller each time, so this ends.
			return rest.length > 0 ? [...refused, ...(await assign(rest))] : refused;
		}
	};

	return (
		<AddItemsDrawer
			kind="import-accounts"
			vars={{ aggregator: name }}
			note={t('common:import-accounts-confirm-description', {
				aggregator: name,
			})}
			confirmExtra={(items) =>
				needsCare(problemIds.current, items)
					? t('common:import-accounts-confirm-warning', { count: items.length })
					: undefined
			}
			explainSearchFailure={(error) =>
				aggregatorFailureText(error, name, t, translate)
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
