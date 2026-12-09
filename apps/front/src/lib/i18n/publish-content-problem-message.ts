// The caller's `t`, whatever namespaces it was opened with.
type TFunction = (key: string, options: Record<string, unknown>) => string;

const NAMESPACE = 'response-message';

const asText = (value: unknown): string | undefined => {
	if (typeof value === 'string' && value.length > 0) {
		return value;
	}
	return undefined;
};

const asCount = (value: unknown): number | undefined => {
	if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
		return value;
	}
	return undefined;
};

const asPositiveCount = (value: unknown): number | undefined => {
	const count = asCount(value);
	if (count !== undefined && count > 0) {
		return count;
	}
	return undefined;
};

// A known subtype keeps its usual spelling, any other one is upper-cased.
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

// The API names a text limit's unit by its counting rule; people read them as two words.
const UNIT_KEYS = new Map([
	['graphemes', 'publish-unit-characters'],
	['characters', 'publish-unit-characters'],
	['utf16', 'publish-unit-characters'],
	['bytes', 'publish-unit-bytes'],
]);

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
		const provider = asText(context.extensions.provider);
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
		return t('publish-image-types-fallback', { ns: NAMESPACE });
	}
	return new Intl.ListFormat(language, {
		style: 'long',
		type: 'disjunction',
	}).format(names);
};

const emptyText: Builder = ({ extensions }) => {
	if (asPositiveCount(extensions.segmentNumber) === undefined) {
		return { key: 'publish-content-empty', params: {} };
	}
	return { key: 'publish-segment-empty', params: {} };
};

const providerDisabled: Builder = ({ extensions }) => {
	const provider =
		asText(extensions.providerLabel) ?? asText(extensions.provider);
	if (provider === undefined) {
		return undefined;
	}
	return { key: 'publish-provider-disabled', params: { provider } };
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
			const imageIndex = asPositiveCount(context.extensions.imageIndex);
			const contentType = asText(context.extensions.contentType);
			if (imageIndex === undefined || contentType === undefined) {
				return undefined;
			}
			return { imageIndex, contentType, types: acceptedTypes(context) };
		}),
	],
	[
		'publish-image-alt-text-required',
		aboutProvider('publish-image-alt-text-required', ({ extensions }) => {
			const imageIndex = asPositiveCount(extensions.imageIndex);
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
			const unitKey = UNIT_KEYS.get(asText(extensions.unit) ?? '');
			if (
				actual === undefined ||
				limit === undefined ||
				unitKey === undefined
			) {
				return undefined;
			}
			return { actual, limit, unit: t(unitKey, { ns: NAMESPACE }) };
		}),
	],
	['publish-provider-disabled', providerDisabled],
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

	let message = t(sentence.key, { ns: NAMESPACE, ...sentence.params });
	const segmentNumber = asPositiveCount(extensions.segmentNumber);
	if (segmentNumber !== undefined) {
		message = t('publish-failure-segment', {
			ns: NAMESPACE,
			index: segmentNumber,
			message,
		});
	}

	const destination = asText(extensions.destination);
	if (destination === undefined) {
		return message;
	}
	return t('publish-failure-destination', {
		ns: NAMESPACE,
		destination,
		message,
	});
};
