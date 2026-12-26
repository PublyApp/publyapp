import type { QueryClient } from '@tanstack/react-query';
import type { UseFormReturn } from 'react-hook-form';
import { buildDirtyPatch, commitDirtyFields } from '~/lib/forms/dirty-patch';
import { getLocalizedFailureMessage } from '~/lib/i18n/localized-failure-message';
import {
	displayLocalMutationFailure,
	toastLocalMutationResult,
} from '~/lib/mutation-feedback/mutation-toast';
import { invalidateStaffUsers } from '~/lib/query/staff-users';

import type { GetStaffUserByIdResult } from '@org/client-ts/models/index';
import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';
import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { recordLastSavedStaffUserEditValues } from './_edit-nav-guard';
import type { StaffUserEditValues } from './_edit-schema';

type IdentityUpdateInput = {
	userId: string;
	firstName?: string | null;
	lastName?: string | null;
	avatarUrl?: string | null;
};

// RHF 7.85 marks array-valued dirty flags as (boolean | undefined)[] (7.54 used
// boolean[]); the readonly element union accepts both shapes without loosening
// any consumer — every reader here only tests truthiness.
type DirtyFields = Record<
	string,
	boolean | ReadonlyArray<boolean | undefined> | undefined
>;

const IDENTITY_FIELDS = ['firstName', 'lastName', 'avatarUrl'] as const;

const buildIdentityUpdateInput = (
	userId: string,
	values: StaffUserEditValues,
	dirtyFields: DirtyFields,
): IdentityUpdateInput => {
	return { userId, ...buildDirtyPatch(values, dirtyFields, IDENTITY_FIELDS) };
};

const commitIdentityFields = (
	methods: UseFormReturn<StaffUserEditValues>,
	values: StaffUserEditValues,
	dirtyFields: DirtyFields,
): void => {
	commitDirtyFields(methods, values, dirtyFields, IDENTITY_FIELDS);
};

/** The roles failed: say so, and when the name was saved before, say that too. */
const reportRoleChangeFailure = async ({
	error,
	hasIdentityChanges,
	setServerError,
	t,
}: {
	error: unknown;
	hasIdentityChanges: boolean;
	setServerError: (message: string) => void;
	t: (key: string, opts?: Record<string, unknown>) => string;
}): Promise<void> => {
	if (!hasIdentityChanges) {
		await displayLocalMutationFailure(error, t('staff-users:unknown-error'));
		return;
	}

	const partialFailureMessage = t(
		'staff-users:staff-user-identity-saved-roles-failed',
		{
			reason: getLocalizedFailureMessage(toApiFailure(error), {
				fallback: t('staff-users:unknown-error'),
			}),
		},
	);
	setServerError(partialFailureMessage);
	toastLocalMutationResult.error(partialFailureMessage);
};

/** Outcome the page must act on. The handler never navigates itself:
 * `react-doctor/tanstack-start-no-navigate-in-render` flags router calls in
 * non-component modules, and navigation belongs at the call site anyway.
 * `'stay'`: nothing to navigate from (failure paths keep the form open). */
export type SubmitStaffUserEditOutcome = 'navigate' | 'stay';

export const submitStaffUserEdit = async ({
	userId,
	values,
	dirtyFields,
	methods,
	updateStaffUserAsync,
	updateStaffUserRolesAsync,
	queryClient,
	setShouldLogout,
	setServerError,
	t,
}: {
	userId: string;
	values: StaffUserEditValues;
	dirtyFields: DirtyFields;
	methods: UseFormReturn<StaffUserEditValues>;
	updateStaffUserAsync: (
		input: IdentityUpdateInput,
	) => Promise<GetStaffUserByIdResult | undefined>;
	updateStaffUserRolesAsync: (input: {
		userId: string;
		roleIds: string[];
	}) => Promise<GetStaffUserByIdResult | undefined>;
	queryClient: QueryClient;
	setShouldLogout: (v: boolean) => void;
	setServerError: (v: string) => void;
	t: (key: string, opts?: Record<string, unknown>) => string;
}): Promise<SubmitStaffUserEditOutcome> => {
	const updateInput = buildIdentityUpdateInput(userId, values, dirtyFields);
	const hasIdentityChanges = Object.keys(updateInput).length > 1;
	const hasRoleChanges = Boolean(dirtyFields.roleIds);

	setServerError('');

	if (hasIdentityChanges) {
		try {
			await updateStaffUserAsync(updateInput);
		} catch (error) {
			if (shouldLogoutForFailure(error)) {
				setShouldLogout(true);
				return 'stay';
			}

			await displayLocalMutationFailure(error, t('staff-users:unknown-error'));
			return 'stay';
		}

		commitIdentityFields(methods, values, dirtyFields);
		await invalidateStaffUsers(queryClient);
	}

	if (hasRoleChanges) {
		try {
			await updateStaffUserRolesAsync({
				userId,
				roleIds: values.roleIds,
			});
		} catch (error) {
			if (shouldLogoutForFailure(error)) {
				setShouldLogout(true);
				return 'stay';
			}

			await reportRoleChangeFailure({
				error,
				hasIdentityChanges,
				setServerError,
				t,
			});
			return 'stay';
		}

		await invalidateStaffUsers(queryClient);
	}

	// The save snapshot replaces the pristine baseline as the guard's truth:
	// written outside render so every stacked blocker closure reads it live
	// during the post-save redirect (#1314-r1 MAJOR).
	recordLastSavedStaffUserEditValues(userId, values);
	toastLocalMutationResult.success(t('staff-users:staff-user-updated-success'));

	return 'navigate';
};

export const computeActionBarStatus = (
	isDirty: boolean,
	attentionCount: number,
	t: (key: string, opts?: Record<string, unknown>) => string,
): string | undefined => {
	if (!isDirty) {
		return undefined;
	}

	if (attentionCount > 0) {
		return `${t('common:unsaved-changes')} · ${t('staff-users:fields-need-attention', { count: attentionCount })}`;
	}

	return t('common:unsaved-changes');
};
