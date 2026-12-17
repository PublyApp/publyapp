import { toastLocalMutationResult } from '~/lib/mutation-feedback/mutation-toast';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';
import type { ApiFailure } from '@org/shared-ts/lib/api-failure/types';

export type ChangeRolesMessages = {
	roleGone: string;
	notMember: string;
	notAllowed: string;
	tooManyRoles: (max: string) => string;
	tooManyRolesUnknown: string;
	lastOwner: string;
};

type Refusal = Extract<ApiFailure, { kind: 'problem' | 'validation' }>;

/** 422: a role of the list is gone; 404: the person left the organisation. */
const toNotFoundMessage = (failure: Refusal, messages: ChangeRolesMessages) => {
	if (failure.kind === 'validation') {
		return messages.roleGone;
	}

	return messages.notMember;
};

/** The API names the limit in its field error (« Cannot assign more than 5 roles »). */
const toLimitMessage = (failure: Refusal, messages: ChangeRolesMessages) => {
	const detail =
		failure.kind === 'validation'
			? failure.fieldErrors.roleIds?.[0]
			: undefined;
	const max = /\d+/.exec(detail ?? '')?.[0];
	if (max === undefined) {
		return messages.tooManyRolesUnknown;
	}

	return messages.tooManyRoles(max);
};

const toMessage = (
	failure: ApiFailure,
	messages: ChangeRolesMessages,
): string | undefined => {
	if (failure.kind !== 'problem' && failure.kind !== 'validation') {
		return undefined;
	}
	switch (failure.translationKey) {
		case 'not-found':
			return toNotFoundMessage(failure, messages);
		case 'forbidden':
			return messages.notAllowed;
		case 'max-roles-per-user-exceeded':
			return toLimitMessage(failure, messages);
		case 'cannot-remove-last-admin':
			return messages.lastOwner;
		default:
			return undefined;
	}
};

/** Tells a refused roles change in plain words when its response key says less
 * than the cause (`CHANGE_ROLES_LOCAL_FAILURE_KEYS`, which the mutation does not
 * toast). Every other refusal was already toasted by the shared handler. */
export const showChangeRolesFailure = (
	error: unknown,
	messages: ChangeRolesMessages,
): void => {
	const message = toMessage(toApiFailure(error), messages);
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
