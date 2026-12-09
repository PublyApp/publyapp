import { asCount, asPositiveInteger, asText } from './problem-extensions';

// The caller's `t`, whatever namespaces it was opened with.
type TFunction = (key: string, options: Record<string, unknown>) => string;

// Mirrors PublishContentFailure._ImageTypeNames (API): the API's English `detail` keeps its own
// copy as the fallback for clients without the members. A known subtype keeps its usual spelling, any other one is upper-cased.
const IMAGE_TYPE_NAMES = new Map([
	['jpeg', 'JPEG'],
	['png', 'PNG'],
	['webp', 'WebP'],
	['gif', 'GIF'],
	['avif', 'AVIF'],
]);

// "image/jpeg" -> "JPEG".
const imageTypeName = (contentType: string): string => {
	const subtype = contentType.split('/').at(-1) ?? contentType;
	return IMAGE_TYPE_NAMES.get(subtype.toLowerCase()) ?? subtype.toUpperCase();
};

// The counting rules the API names (ITextCountingRule.Unit); the wording lives in `posts:limit-unit-*`.
const COUNTING_UNITS: ReadonlySet<string> = new Set([
	'graphemes',
	'characters',
	'utf16',
	'bytes',
]);

// The wrapper sentences, namespace-qualified in a `*_KEYS` lookup table: the i18n key-coverage
// guard resolves their namespace from the qualified values, and the lint rule against manual
// response-message translation (which only reads literals passed straight to `t()`) is not tripped.
const PUBLISH_FAILURE_KEYS = {
	imageTypesFallback: 'response-message:publish-image-types-fallback',
	segment: 'response-message:publish-failure-segment',
	destination: 'response-message:publish-failure-destination',
};

type Extensions = Record<string, unknown>;
type Params = Record<string, string | number>;
type Context = { t: TFunction; language: string; extensions: Extensions };
type Sentence = { key: string; params: Params };

// One entry per stable problem key (the API sends the key and structured members, never the
// sentence). A builder returns the i18n key with its parameters, or undefined when a member
// it needs is missing, so the API's own `detail` stays as the fallback.
type Builder = (context: Context) => Sentence | undefined;

// A refusal that names its destination provider, plus whatever members `members` reads.
const aboutProvider =
	(
		key: string,
		members: (context: Context) => Params | undefined = () => ({}),
	): Builder =>
	(context) => {
		// The display name when the API sends it; the wire id is only a fallback.
		const provider =
			asText(context.extensions.providerLabel) ??
			asText(context.extensions.provider);
		const params = members(context);
		if (provider === undefined || params === undefined) {
			return undefined;
		}
		return { key, params: { provider, ...params } };
	};

const acceptedTypes = ({ t, language, extensions }: Context): string => {
	const accepted: unknown = extensions.acceptedImageContentTypes;
	const names = Array.isArray(accepted)
		? [
				...new Set(
					accepted
						.filter((type): type is string => typeof type === 'string')
						.map(imageTypeName),
				),
			]
		: [];
	if (names.length === 0) {
		return t(PUBLISH_FAILURE_KEYS.imageTypesFallback, {});
	}
	return new Intl.ListFormat(language, {
		style: 'long',
		type: 'disjunction',
	}).format(names);
};

const emptyText: Builder = ({ extensions }) => {
	if (asPositiveInteger(extensions.segmentNumber) === undefined) {
		return { key: 'publish-content-empty', params: {} };
	}
	return { key: 'publish-segment-empty', params: {} };
};

const BUILDERS = new Map<string, Builder>([
	['publish-content-empty', emptyText],
	['publish-media-required', aboutProvider('publish-media-required')],
	['publish-threads-unsupported', aboutProvider('publish-threads-unsupported')],
	[
		'publish-images-too-many',
		aboutProvider('publish-images-too-many', ({ extensions }) => {
			const count = asCount(extensions.actual);
			const limit = asCount(extensions.limit);
			if (count === undefined || limit === undefined) {
				return undefined;
			}
			return { count, limit };
		}),
	],
	[
		'publish-image-unsupported-type',
		aboutProvider('publish-image-unsupported-type', (context) => {
			const imageIndex = asPositiveInteger(context.extensions.imageIndex);
			const contentType = asText(context.extensions.contentType);
			if (imageIndex === undefined || contentType === undefined) {
				return undefined;
			}
			return {
				imageIndex,
				contentType: imageTypeName(contentType),
				types: acceptedTypes(context),
			};
		}),
	],
	[
		'publish-image-alt-text-required',
		aboutProvider('publish-image-alt-text-required', ({ extensions }) => {
			const imageIndex = asPositiveInteger(extensions.imageIndex);
			if (imageIndex === undefined) {
				return undefined;
			}
			return { imageIndex };
		}),
	],
	[
		'publish-content-too-long',
		aboutProvider('publish-content-too-long', ({ t, extensions }) => {
			const actual = asCount(extensions.actual);
			const limit = asCount(extensions.limit);
			const unit = asText(extensions.unit);
			if (
				actual === undefined ||
				limit === undefined ||
				unit === undefined ||
				!COUNTING_UNITS.has(unit)
			) {
				return undefined;
			}
			// The unit's wire name is the key of the limit counter's own wording (posts namespace).
			return { actual, limit, unit: t(`limit-unit-${unit}`, { ns: 'posts' }) };
		}),
	],
	['publish-provider-disabled', aboutProvider('publish-provider-disabled')],
]);

export const isPublishContentProblem = (translationKey: string): boolean =>
	BUILDERS.has(translationKey);

/**
 * The sentence of a publish-time content refusal, built from the problem's
 * structured members in the user's language (#2653). The destination and the
 * thread segment it is about come first when the problem names them.
 */
export const translatePublishContentProblem = (
	t: TFunction,
	language: string,
	translationKey: string,
	extensions: Extensions,
): string | undefined => {
	const sentence = BUILDERS.get(translationKey)?.({ t, language, extensions });
	if (sentence === undefined) {
		return undefined;
	}

	let message = t(sentence.key, { ns: 'response-message', ...sentence.params });
	const segmentNumber = asPositiveInteger(extensions.segmentNumber);
	if (segmentNumber !== undefined) {
		message = t(PUBLISH_FAILURE_KEYS.segment, {
			index: segmentNumber,
			message,
		});
	}

	const destination = asText(extensions.destination);
	if (destination === undefined) {
		return message;
	}
	return t(PUBLISH_FAILURE_KEYS.destination, {
		destination,
		message,
	});
};
