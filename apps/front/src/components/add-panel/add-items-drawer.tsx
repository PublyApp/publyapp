import type {
	AddPanelItem,
	AddPanelResult,
	AddPanelSearchResult,
} from '@radandevist/radan-ui/add-panel';
import type { ComponentProps } from 'react';
import {
	displayLocalMutationFailure,
	toastLocalMutationResult,
} from '~/lib/mutation-feedback/mutation-toast';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';
import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { AddItemsPanel, type AddItemsWords } from './add-items-panel';
import type { AddPeopleFlow } from './use-add-people-flow';

export const ADD_ITEMS_LIMIT = 100;
const NO_REASONS: ReadonlyMap<string, string> = new Map();

/** One message per failure: the server's cause, or « it is gone »; else the panel's alone. */
export const reportSaveFailure = async (error: unknown, gone: string) => {
	const failure = toApiFailure(error);
	if (failure.kind === 'problem' && failure.status === 404) {
		toastLocalMutationResult.error(gone);
	} else if (
		failure.kind === 'network' ||
		(failure.kind === 'problem' && failure.translationKey)
	) {
		await displayLocalMutationFailure(error, '');
	}
};

export type AddItemsDrawerProps = {
	words: AddItemsWords;
	icons?: ComponentProps<typeof AddItemsPanel>['icons'];
	flow: AddPeopleFlow;
	/** What the server takes in one call. */
	limit: number;
	/** The text of each refusal code the server gives; an unknown code shows as it is. */
	reasons?: ReadonlyMap<string, string>;
	/** Said once when everything chosen went in; leave it out when the save already says it. */
	savedMessage?: (count: number) => string;
	/** Tells a failed save to the user, unless the save already did. */
	reportFailure: (error: unknown) => Promise<void> | void;
	search: (query: string) => Promise<AddPanelSearchResult>;
	assign: (ids: string[]) => Promise<{ id: string; reason: string }[]>;
	onSessionExpired: () => void;
};

/** The add panel, wired: the screens give their words, data and save. */
export const AddItemsDrawer = ({
	flow,
	reasons = NO_REASONS,
	savedMessage,
	reportFailure,
	search,
	assign,
	onSessionExpired,
	...panel
}: AddItemsDrawerProps) => {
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
			open={flow.isOpen}
			onOpenChange={flow.setOpen}
			search={search}
			onSave={save}
			onSaved={(added) => {
				if (added > 0 && added === flow.choices) {
					if (savedMessage) {
						toastLocalMutationResult.success(savedMessage(added));
					}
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
