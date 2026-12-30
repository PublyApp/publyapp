import type {
	AddPanelItem,
	AddPanelResult,
	AddPanelSearchResult,
} from '@radandevist/radan-ui/add-panel';
import { useTranslation } from 'react-i18next';
import {
	displayLocalMutationFailure,
	toastLocalMutationResult,
} from '~/lib/mutation-feedback/mutation-toast';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';
import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { AddPeoplePanel } from './add-people-panel';
import type { AddPeopleFlow } from './use-add-people-flow';

/** What the server takes per list page and per save. */
export const ADD_PEOPLE_LIMIT = 100;

/** One message per failure: the server's cause, or « role gone »; else the panel's alone. */
const reportSaveFailure = async (error: unknown, roleGone: string) => {
	const failure = toApiFailure(error);
	if (failure.kind === 'problem' && failure.status === 404) {
		toastLocalMutationResult.error(roleGone);
	} else if (
		failure.kind === 'network' ||
		(failure.kind === 'problem' && failure.translationKey)
	) {
		await displayLocalMutationFailure(error, '');
	}
};

export type AddPeopleDrawerProps = {
	roleName: string;
	flow: AddPeopleFlow;
	/** What “no longer there” means for these people (staff member, organisation member). */
	notFoundReason: string;
	/** One answer of the search: the people found, who holds the role greyed. */
	search: (query: string) => Promise<AddPanelSearchResult>;
	/** One batch; the refusals come back, a failure throws. */
	assign: (ids: string[]) => Promise<{ id: string; reason: string }[]>;
	onSessionExpired: () => void;
};

/** The add-people panel of a role, wired: the staff and organisation role screens give only their data. */
export const AddPeopleDrawer = ({
	roleName,
	flow,
	notFoundReason,
	search,
	assign,
	onSessionExpired,
}: AddPeopleDrawerProps) => {
	const { t } = useTranslation('common');

	const reasons = new Map([
		['already_assigned', t('staff-role-add-refused-already-assigned')],
		['not_found', notFoundReason],
		['max_roles_exceeded', t('staff-role-add-refused-max-roles-exceeded')],
	]);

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
				await reportSaveFailure(error, t('add-people-role-gone'));
			}
			throw error;
		}
	};

	if (!flow.canAssign) {
		return null;
	}

	return (
		<AddPeoplePanel
			roleName={roleName}
			open={flow.isOpen}
			onOpenChange={flow.setOpen}
			search={search}
			limit={ADD_PEOPLE_LIMIT}
			onSave={save}
			onSaved={(added) => {
				if (added > 0 && added === flow.choices) {
					toastLocalMutationResult.success(
						t('staff-role-add-success', { count: added, role: roleName }),
					);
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
