import { toastLocalMutationResult } from '~/lib/mutation-feedback/mutation-toast';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';
import type { ApiFailure } from '@org/shared-ts/lib/api-failure/types';

type Translate = (key: string, options?: Record<string, string>) => string;
type Refusal = Extract<ApiFailure, { kind: 'problem' | 'validation' }>;

/** The API names the limit in its field error (« Cannot assign more than 5 roles »). */
const toLimitMessage = (failure: Refusal, t: Translate) => {
	const detail =
		failure.kind === 'validation'
			? failure.fieldErrors.roleIds?.[0]
			: undefined;
	const max = /\d+/.exec(detail ?? '')?.[0];
	if (max === undefined) {
		return t('member-roles-limit-unknown');
	}

	return t('member-roles-limit', { max });
};

const toMessage = (failure: ApiFailure, t: Translate): string | undefined => {
	if (failure.kind !== 'problem' && failure.kind !== 'validation') {
		return undefined;
	}
	switch (failure.translationKey) {
		case 'not-found':
			// 422: a role of the list is gone; 404: the person left the organisation.
			return t(
				failure.kind === 'validation'
					? 'member-roles-gone'
					: 'member-roles-not-member',
			);
		case 'forbidden':
			return t('member-roles-forbidden');
		case 'max-roles-per-user-exceeded':
			return toLimitMessage(failure, t);
		case 'cannot-remove-last-admin':
			return t('member-roles-last-owner');
		default:
			return undefined;
	}
};

/** Tells a refused roles change in plain words when its response key says less
 * than the cause (`CHANGE_ROLES_LOCAL_FAILURE_KEYS`, which the mutation does not
 * toast). Every other refusal was already toasted by the shared handler. */
export const showChangeRolesFailure = (error: unknown, t: Translate): void => {
	const message = toMessage(toApiFailure(error), t);
	if (message !== undefined) {
		toastLocalMutationResult.error(message);
	}
};

/** The API refused because another admin changed the member's roles after the
 * drawer opened (409, nothing written). */
export const isRolesChangedMeanwhile = (error: unknown): boolean => {
	const failure = toApiFailure(error);

	return (
		failure.kind === 'problem' &&
		failure.translationKey === 'member-roles-changed'
	);
};
