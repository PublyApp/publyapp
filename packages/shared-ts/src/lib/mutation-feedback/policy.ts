import type { JsonObject } from '../../types/json.types';
import type { ApiFailure } from '../api-failure/types';
import type {
	MutationFailureFeedback,
	MutationFeedbackIntent,
	MutationSuccessFeedback,
} from './types';

type SuccessResponseFields = {
	translationKey?: string;
	fallbackMessage?: string;
};

const extractSuccessResponseFields = (data: unknown): SuccessResponseFields => {
	if (data === null || typeof data !== 'object' || Array.isArray(data)) {
		return {};
	}

	// A mutation's success payload is external JSON; probe its two known
	// string members instead of asserting a shape the API never promised.
	// The API's `ApiResponse` carries its translation key as `key`.
	const response = data as JsonObject;
	const fields: SuccessResponseFields = {};
	const translationKey = response.translationKey ?? response.key;

	if (typeof translationKey === 'string') {
		fields.translationKey = translationKey;
	}

	if (typeof response.message === 'string') {
		fields.fallbackMessage = response.message;
	}

	return fields;
};

const getFailureTranslationKey = (failure: ApiFailure): string | undefined => {
	if (failure.kind === 'problem' || failure.kind === 'validation') {
		return failure.translationKey;
	}

	return undefined;
};

const getFailureFallbackMessage = (failure: ApiFailure): string | undefined => {
	switch (failure.kind) {
		case 'problem':
		case 'validation':
			return failure.detail ?? failure.title;
		case 'network':
		case 'unknown':
			return failure.message;
		case 'abort':
			return undefined;
	}
};

export const resolveMutationFailureIntent = (
	failure: ApiFailure,
	feedback: MutationFailureFeedback,
): MutationFeedbackIntent => {
	if (failure.kind === 'abort') {
		return { kind: 'silent', reason: 'abort' };
	}

	if (
		(failure.kind === 'problem' || failure.kind === 'validation') &&
		failure.status === 401
	) {
		return { kind: 'silent', reason: 'unauthorized' };
	}

	if (failure.kind === 'validation' && feedback.validationHandledByForm) {
		return { kind: 'silent', reason: 'handled-validation' };
	}

	if (feedback.skipGlobalErrorHandler) {
		return { kind: 'silent', reason: 'local-error-owner' };
	}

	const translationKey = getFailureTranslationKey(failure);
	if (
		translationKey !== undefined &&
		feedback.silentFailureKeys?.includes(translationKey)
	) {
		return { kind: 'silent', reason: 'local-error-owner' };
	}

	const fallbackMessage = getFailureFallbackMessage(failure);
	const failureIntent: MutationFeedbackIntent = { kind: 'error', failure };
	if (translationKey !== undefined) {
		failureIntent.translationKey = translationKey;
	}
	if (fallbackMessage !== undefined) {
		failureIntent.fallbackMessage = fallbackMessage;
	}
	return failureIntent;
};

export const resolveMutationSuccessIntent = (
	data: unknown,
	feedback: MutationSuccessFeedback,
): MutationFeedbackIntent => {
	if (feedback.successMessage !== undefined) {
		return { kind: 'success', translationKey: feedback.successMessage };
	}

	if (feedback.silentSuccess) {
		return { kind: 'silent', reason: 'configured-silent-success' };
	}

	return {
		kind: 'success',
		...extractSuccessResponseFields(data),
	};
};
