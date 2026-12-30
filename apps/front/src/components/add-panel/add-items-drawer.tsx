import type {
	AddPanelItem,
	AddPanelResult,
	AddPanelSearchResult,
} from '@radandevist/radan-ui/add-panel';
import { type ComponentProps, useState } from 'react';
import { toastLocalMutationResult } from '~/lib/mutation-feedback/mutation-toast';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';
import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { ADD_ITEMS_LIMIT, AddItemsPanel } from './add-items-panel';
import type { AddPeopleFlow } from './use-add-people-flow';

const NO_REASONS: ReadonlyMap<string, string> = new Map();

export type AddItemsDrawerProps = Pick<
	ComponentProps<typeof AddItemsPanel>,
	'kind' | 'vars' | 'icons' | 'limit' | 'note'
> & {
	flow: AddPeopleFlow;
	/** The text of each refusal code the server gives; an unknown code shows as it is. */
	reasons?: ReadonlyMap<string, string>;
	/** Said once when everything chosen went in; leave it out when the save already says it. */
	savedMessage?: (count: number) => string;
	/** Tells a failed save to the user, unless the save already did. */
	reportFailure: (error: unknown) => Promise<void> | void;
	search: (query: string) => Promise<AddPanelSearchResult>;
	/** The sentence for a failed search, when the server's own answer is better than « the search failed ». */
	explainSearchFailure?: (error: unknown) => string | undefined;
	assign: (ids: string[]) => Promise<{ id: string; reason: string }[]>;
	onSessionExpired: () => void;
};

/** The add panel, wired: the screens give their kind, data and save. */
export const AddItemsDrawer = ({
	flow,
	reasons = NO_REASONS,
	limit = ADD_ITEMS_LIMIT,
	savedMessage,
	reportFailure,
	search,
	explainSearchFailure,
	assign,
	onSessionExpired,
	...panel
}: AddItemsDrawerProps) => {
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
			setFailure({
				text: explainSearchFailure?.(error),
				// Without the right to the list, trying again can never work.
				canRetry: !(
					cause.kind === 'problem' &&
					(cause.status === 401 || cause.status === 403)
				),
			});
			throw error;
		}
	};

	const save = async (batch: AddPanelItem[]): Promise<AddPanelResult> => {
		try {
			const refused = await assign(batch.map((item) => item.id));
			return {
				refused: refused.map(({ id, reason }) => ({
					id,
					reason: reasons.get(reason) ?? reason,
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
			failedText={failure?.text}
			canRetry={failure?.canRetry ?? true}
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
