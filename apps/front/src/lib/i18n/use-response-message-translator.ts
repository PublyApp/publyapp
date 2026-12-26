import type { i18n as I18nInstance } from 'i18next';
import { useTranslation } from 'react-i18next';
import { formatBytes } from '~/lib/format-bytes';

import { asPositiveInteger, asText } from './problem-extensions';
import {
	isPublishContentProblem,
	translatePublishContentProblem,
} from './publish-content-problem-message';

const RESPONSE_MESSAGE_NAMESPACE = 'response-message';

/**
 * Response keys with no message of their own: the generic status keys and the
 * generic validation keys translate to a bare status name ("Bad request",
 * "Request body validation failed"), which says less than the screen's own
 * sentence. They resolve to nothing, so the screen says its own translated
 * sentence; a cause worth telling has its own key.
 */
const NO_OWN_MESSAGE: ReadonlySet<string> = new Set([
	'bad-request',
	'unauthorized',
	'forbidden',
	'not-found',
	'unprocessable-entity',
	'internal-server-error',
	'request-body-validation-failed',
	'query-parameters-validation-failed',
	'request-body-missing',
	'query-parameters-missing',
]);

/** Whether the viewer reads English, where the API's own `detail` is shown. */
export const isEnglishLanguage = (
	i18n: Pick<I18nInstance, 'language' | 'resolvedLanguage'> | undefined,
): boolean => (i18n?.resolvedLanguage ?? i18n?.language ?? '').startsWith('en');

const RENDITION_INVALID_PROBLEM = 'publish-rendition-invalid';
const SEGMENT_BLANK_PROBLEM = 'post-segment-blank';
// The handler's own refusal and Kestrel's transport 413 on an upload endpoint.
const IMAGE_TOO_LARGE_PROBLEMS: ReadonlySet<string> = new Set([
	'post-image-too-large',
	'upload-file-too-large',
]);
const SEGMENT_IMAGE_LIMIT_PROBLEM = 'post-segment-image-limit-reached';
const DETAIL_NAMES_THE_TARGET: ReadonlySet<string> = new Set([
	RENDITION_INVALID_PROBLEM,
	SEGMENT_BLANK_PROBLEM,
	SEGMENT_IMAGE_LIMIT_PROBLEM,
]);
const SEAT_LIMIT_PROBLEM = 'tenant-seat-limit-reached';
const TOO_MANY_ROLES_PROBLEM = 'too-many-roles-for-invitee';

/** What the translator needs of i18next's `t`; both the hook's and the instance's fit. */
type Translate = (key: string, options?: Record<string, unknown>) => string;

/**
 * The `translate` option of `getFailureMessage`: a localized message for a
 * backend `translationKey`, or `undefined` to keep the API's own `detail`.
 *
 * - English UI: `undefined`, except the too-large image refusals, which are built
 *   from `maxBytes` like the French one so a limit reads the same everywhere, and
 *   the publish-time content refusals (see below).
 * - The publish-time content refusals (`publish-content-too-long`, `publish-media-required`,
 *   ...) are built in both languages from the problem's structured members (provider,
 *   limit, actual, unit, image index, accepted types, segment, destination); without
 *   them the `detail` stays.
 * - Any other key resolves through the always-loaded `response-message`
 *   namespace; the generic keys (see `NO_OWN_MESSAGE`) and a key that namespace
 *   does not know resolve to `undefined`. `getLocalizedFailureMessage` then says
 *   the screen's own sentence outside English, never the API's `detail`.
 * - `post-segment-blank` is built from the problem's `segmentNumber`, so the message
 *   names the empty follow-up; without it the `detail` stays.
 * - `publish-rendition-invalid` is built from the problem's structured members
 *   (`reason`, `destination`, `segmentNumber`), so the message still names the
 *   destination and the segment; without them the `detail` stays.
 */
export const createResponseMessageTranslator = (
	t: Translate,
	i18n: Pick<I18nInstance, 'language' | 'resolvedLanguage'>,
) => {
	const isEnglish = isEnglishLanguage(i18n);

	const translateRenditionInvalid = (
		extensions: Record<string, unknown>,
	): string | undefined => {
		const destination = asText(extensions.destination);
		const index = asPositiveInteger(extensions.segmentNumber);
		if (destination === undefined || index === undefined) {
			return undefined;
		}

		switch (extensions.reason) {
			case 'SegmentTextBlank':
				return t('posts:override-blank', { destination, index });
			case 'SegmentTextTooLong':
				return t('posts:override-over-limit', { destination, index });
			case 'SegmentOutOfRange':
				return t('posts:override-segment-missing', { destination, index });
			default:
				return undefined;
		}
	};

	const translateSegmentImageLimit = (
		extensions: Record<string, unknown>,
	): string | undefined => {
		const limit = asPositiveInteger(extensions.limit);
		if (limit === undefined) {
			return undefined;
		}
		return t('posts:segment-image-limit', { limit });
	};

	const translateSeatLimit = (
		extensions: Record<string, unknown>,
	): string | undefined => {
		const count = asPositiveInteger(extensions.limit);
		if (count === undefined) {
			return undefined;
		}
		return t(SEAT_LIMIT_PROBLEM, { ns: RESPONSE_MESSAGE_NAMESPACE, count });
	};

	// Names the roles limit the API gave in its detail (« ... more than 5 roles »).
	const translateRolesLimit = (
		extensions: Record<string, unknown>,
	): string | undefined => {
		const max = /\d+/.exec(asText(extensions.detail) ?? '')?.[0];
		if (max === undefined) {
			return undefined;
		}
		return t('common:invite-roles-limit', { max });
	};

	const translateKnownKey = (
		translationKey: string,
		extensions: Record<string, unknown>,
	): string | undefined => {
		if (NO_OWN_MESSAGE.has(translationKey)) {
			return undefined;
		}

		// A missing key renders as itself; naming it as the default value is how
		// an absent entry is told apart from a real one.
		const message = t(translationKey, {
			replace: extensions,
			ns: RESPONSE_MESSAGE_NAMESPACE,
			defaultValue: translationKey,
		});
		// An unknown key, or a message whose placeholders the problem did not
		// fill, has nothing to show: the caller says its own sentence.
		if (message === translationKey || message.includes('{{')) {
			return undefined;
		}
		return message;
	};

	return (
		translationKey: string,
		extensions: Record<string, unknown>,
	): string | undefined => {
		// Names the size limit from the problem's `maxBytes` (decimal units, in the
		// user's language) instead of a raw byte count (#2421).
		if (IMAGE_TOO_LARGE_PROBLEMS.has(translationKey)) {
			const maxBytes = asPositiveInteger(extensions.maxBytes);
			if (maxBytes === undefined) {
				return undefined;
			}
			return t('common:image-too-large', {
				size: formatBytes(maxBytes, i18n.language, 'limit'),
			});
		}

		// The publish-time content refusals carry the key and structured members only: the
		// sentence is built here, in both languages (#2653).
		if (isPublishContentProblem(translationKey)) {
			return translatePublishContentProblem(
				t,
				i18n.language,
				translationKey,
				extensions,
			);
		}

		// Names the organisation's place limit, with the plural of the user's language.
		if (translationKey === SEAT_LIMIT_PROBLEM) {
			return translateSeatLimit(extensions);
		}

		if (translationKey === TOO_MANY_ROLES_PROBLEM) {
			return translateRolesLimit(extensions);
		}

		// These name the destination, the follow-up or its number: in English the
		// API's own detail says as much, so it stays. Every other known key says
		// our sentence in every language.
		if (isEnglish && DETAIL_NAMES_THE_TARGET.has(translationKey)) {
			return undefined;
		}

		if (translationKey === RENDITION_INVALID_PROBLEM) {
			return translateRenditionInvalid(extensions);
		}

		// Names the empty follow-up by its number in the thread (#2181).
		if (translationKey === SEGMENT_BLANK_PROBLEM) {
			const index = asPositiveInteger(extensions.segmentNumber);
			if (index === undefined) {
				return undefined;
			}
			return t('posts:segment-blank', { index });
		}

		// Names the follow-up's own image limit (not a post's).
		if (translationKey === SEGMENT_IMAGE_LIMIT_PROBLEM) {
			return translateSegmentImageLimit(extensions);
		}

		return translateKnownKey(translationKey, extensions);
	};
};

/** The hook form: it re-renders with the language and loads the namespaces. */
export const useResponseMessageTranslator = () => {
	const { t, i18n } = useTranslation([
		RESPONSE_MESSAGE_NAMESPACE,
		'posts',
		'common',
	]);
	return createResponseMessageTranslator(t, i18n);
};
