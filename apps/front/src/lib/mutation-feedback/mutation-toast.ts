import type { i18n as I18nInstance, Namespace } from 'i18next';
import { getBrowserI18n, registerBrowserI18n } from '~/lib/i18n/browser-i18n';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';
import type { ApiFailure } from '@org/shared-ts/lib/api-failure/types';
import { logger, toLogError } from '@org/shared-ts/lib/logger';
import { resolveMutationFailureIntent } from '@org/shared-ts/lib/mutation-feedback/policy';
import type { MutationFeedbackIntent } from '@org/shared-ts/lib/mutation-feedback/types';

const COMMON_NAMESPACE = 'common';
const RESPONSE_MESSAGE_NAMESPACE = 'response-message';
const GENERIC_ERROR_KEY = 'an-error-occurred';
const NETWORK_FAILURE_KEY = 'mutation-network-failure';
const GENERIC_ERROR_FALLBACK = 'An error occurred';

let sonnerModulePromise: Promise<typeof import('sonner')> | null = null;

const isBrowser = (): boolean => typeof window !== 'undefined';

export const registerMutationToastI18n = (
	instance: I18nInstance | undefined,
): void => {
	if (!isBrowser()) {
		return;
	}

	registerBrowserI18n(instance);
};

const loadSonner = async (): Promise<typeof import('sonner') | undefined> => {
	if (!isBrowser()) {
		return undefined;
	}

	if (sonnerModulePromise === null) {
		sonnerModulePromise = import('sonner');
	}

	try {
		return await sonnerModulePromise;
	} catch (error) {
		sonnerModulePromise = null;
		logger.error('[Mutation Toast Error]', { error: toLogError(error) });
		return undefined;
	}
};

const translateIfPresent = (
	key: string,
	namespace: Namespace,
	replace?: Record<string, unknown>,
): string | undefined => {
	const instance = getBrowserI18n();
	if (!instance || !instance.exists(key, { ns: namespace })) {
		return undefined;
	}

	return instance.t(key, { ns: namespace, replace });
};

/** The problem's extension members fill a message's `{{placeholders}}`. */
const toReplacements = (failure: ApiFailure) =>
	failure.kind === 'problem' || failure.kind === 'validation'
		? failure.extensions
		: undefined;

const resolveMessage = (intent: MutationFeedbackIntent): string | undefined => {
	if (intent.kind === 'silent') {
		return undefined;
	}

	if (intent.kind === 'error') {
		if (intent.translationKey) {
			const responseMessage = translateIfPresent(
				intent.translationKey,
				RESPONSE_MESSAGE_NAMESPACE,
				toReplacements(intent.failure),
			);
			if (responseMessage !== undefined) {
				return responseMessage;
			}
		}

		// A dropped connection says so in the user's language, not the browser's
		// raw « Failed to fetch ».
		const offline =
			intent.failure.kind === 'network'
				? translateIfPresent(NETWORK_FAILURE_KEY, COMMON_NAMESPACE)
				: undefined;

		return (
			offline ??
			intent.fallbackMessage ??
			translateIfPresent(GENERIC_ERROR_KEY, COMMON_NAMESPACE) ??
			GENERIC_ERROR_FALLBACK
		);
	}

	if (intent.translationKey) {
		const responseMessage = translateIfPresent(
			intent.translationKey,
			RESPONSE_MESSAGE_NAMESPACE,
		);
		if (responseMessage !== undefined) {
			return responseMessage;
		}

		const commonMessage = translateIfPresent(
			intent.translationKey,
			COMMON_NAMESPACE,
		);
		if (commonMessage !== undefined) {
			return commonMessage;
		}
	}

	return intent.fallbackMessage;
};

export type ToastMethod = 'default' | 'error' | 'info' | 'success' | 'warning';

const displayToast = async (
	method: ToastMethod,
	message: string,
	description?: string,
	durationMs?: number,
): Promise<void> => {
	const sonner = await loadSonner();
	if (!sonner) {
		return;
	}

	const options = { description, duration: durationMs };
	const hasOptions =
		options.description !== undefined || options.duration !== undefined;

	try {
		if (!hasOptions) {
			if (method === 'default') {
				sonner.toast(message);
			} else {
				sonner.toast[method](message);
			}
		} else if (method === 'default') {
			sonner.toast(message, options);
		} else {
			sonner.toast[method](message, options);
		}
	} catch (error) {
		logger.error('[Mutation Toast Error]', { error: toLogError(error) });
	}
};

export const displayMutationFeedback = async (
	intent: MutationFeedbackIntent,
): Promise<void> => {
	if (intent.kind === 'silent' || !isBrowser()) {
		return;
	}

	const message = resolveMessage(intent);
	if (!message) {
		return;
	}

	await displayToast(intent.kind, message);
};

/** A toast worded from a namespace key with interpolation: for the cases the
 * shared key text cannot word (it must name the aggregator or the accounts). */
export const toastTranslated = (
	method: 'error' | 'success',
	key: string,
	namespace: Namespace,
	values: Record<string, string>,
): void => {
	const message = getBrowserI18n()?.t(key, { ns: namespace, ...values });
	if (message) {
		void displayToast(method, message);
	}
};

export const displayLocalMutationFailure = async (
	error: unknown,
	fallbackMessage?: string,
): Promise<void> => {
	const failure = toApiFailure(error);
	const intent = resolveMutationFailureIntent(failure, {});

	if (intent.kind !== 'error') {
		await displayMutationFeedback(intent);
		return;
	}

	await displayMutationFeedback(
		intent.fallbackMessage === undefined && fallbackMessage !== undefined
			? { ...intent, fallbackMessage }
			: intent,
	);
};

/**
 * Local, message-only toasts for inline mutation feedback. The optional
 * `description` and `durationMs` parameters and the `default` variant are the
 * toast-contrast fixture's way of raising a described neutral toast through
 * the real product API (routes/field-validation.tsx) — that fixture is their
 * only consumer today; every product call site passes a single message string.
 *
 * `durationMs` exists because Sonner's 4 s default auto-dismiss was the
 * binding constraint on every one of the contrast guard's 38 measurements
 * (#2260 FIX-FLAKY): a measurement batch that outran the window lost its toast
 * mid-read. The fixture asks for a duration far beyond any run; product call
 * sites keep Sonner's default by omission.
 *
 * `satisfies Record<ToastMethod, …>` pins this object to the `ToastMethod`
 * union: the toast-contrast guard's type-level equality check ties this
 * adapter's keys to the measured variant classes
 * (e2e/toast-contrast.spec.ts), so growing a method here without measuring
 * a toast for it fails the guard, and the `loading` method is deliberately
 * absent — `loading` toasts are not raisable, which is the reason the
 * guard excludes that class.
 */
export const toastLocalMutationResult = {
	default(message: string, description?: string, durationMs?: number): void {
		void displayToast('default', message, description, durationMs);
	},
	success(message: string, description?: string, durationMs?: number): void {
		void displayToast('success', message, description, durationMs);
	},
	error(message: string, description?: string, durationMs?: number): void {
		void displayToast('error', message, description, durationMs);
	},
	warning(message: string, description?: string, durationMs?: number): void {
		void displayToast('warning', message, description, durationMs);
	},
	info(message: string, description?: string, durationMs?: number): void {
		void displayToast('info', message, description, durationMs);
	},
} satisfies Record<
	ToastMethod,
	(message: string, description?: string, durationMs?: number) => void
>;
