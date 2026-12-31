import type {
	AddPanelItem,
	AddPanelResult,
	AddPanelSearchResult,
} from '@radandevist/radan-ui/add-panel';
import { type ComponentProps, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toastLocalMutationResult } from '~/lib/mutation-feedback/mutation-toast';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';
import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { ADD_ITEMS_LIMIT, AddItemsPanel } from './add-items-panel';
import { shortRefusal } from './refusal-reason';
import type { AddPeopleFlow } from './use-add-people-flow';

export type AddItemsDrawerProps = Pick<
	ComponentProps<typeof AddItemsPanel>,
	'kind' | 'vars' | 'icons' | 'limit' | 'note' | 'pictureFrame' | 'confirmExtra'
> & {
	flow: AddPeopleFlow;
	/** Said once when everything chosen went in; leave it out when the save already says it. */
	savedMessage?: (count: number) => string;
	/** Tells a failed save to the user, unless the save already did. */
	reportFailure: (error: unknown) => Promise<void> | void;
	search: (query: string) => Promise<AddPanelSearchResult>;
	/** The sentence for a failed search, when the server's own answer is better than « the search failed ». */
	explainSearchFailure?: (error: unknown) => string | undefined;
	/** Response keys of a refused list that trying again cannot cure: no « Try again » for them. */
	noRetryKeys?: ReadonlySet<string>;
	/** The refused ones, each with the server's code (see `refusal-reason.ts`). */
	assign: (
		ids: string[],
	) => Promise<{ id: string; reason: string; limit?: number | null }[]>;
	onSessionExpired: () => void;
};

/** The add panel, wired: the screens give their kind, data and save. */
export const AddItemsDrawer = ({
	flow,
	limit = ADD_ITEMS_LIMIT,
	savedMessage,
	reportFailure,
	search,
	explainSearchFailure,
	noRetryKeys,
	assign,
	onSessionExpired,
	...panel
}: AddItemsDrawerProps) => {
	const { t } = useTranslation('common');
	const [failure, setFailure] = useState<{
		text?: string;
		canRetry: boolean;
	}>();
	const searchAndNote = async (query: string) => {
		try {
			const answer = await search(query);
			setFailure(undefined);
			return answer;
		} catch (error) {
			const cause = toApiFailure(error);
			const hopeless =
				cause.kind === 'problem' &&
				([401, 403].includes(cause.status) ||
					noRetryKeys?.has(cause.translationKey ?? ''));
			setFailure({ text: explainSearchFailure?.(error), canRetry: !hopeless });
			throw error;
		}
	};

	const save = async (batch: AddPanelItem[]): Promise<AddPanelResult> => {
		try {
			const refused = await assign(batch.map((item) => item.id));
			return {
				refused: refused.map(({ id, reason, limit }) => ({
					id,
					reason: shortRefusal(t, reason, limit, panel.vars),
				})),
			};
		} catch (error) {
			if (shouldLogoutForFailure(error)) {
				onSessionExpired();
			} else {
				await reportFailure(error);
			}
			throw error;
		}
	};

	if (!flow.canAssign) {
		return null;
	}

	return (
		<AddItemsPanel
			{...panel}
			limit={limit}
			open={flow.isOpen}
			onOpenChange={flow.setOpen}
			failure={failure}
			search={searchAndNote}
			onSave={save}
			onSaved={(added) => {
				if (savedMessage && added > 0 && added === flow.choices) {
					toastLocalMutationResult.success(savedMessage(added));
				}
			}}
			onChoicesChange={flow.setChoices}
			leaveRequest={
				flow.dialogs.isNavigationBlocked
					? {
							onLeave: flow.dialogs.onLeavePage,
							onStay: flow.dialogs.onStayOnPage,
						}
					: undefined
			}
		/>
	);
};
