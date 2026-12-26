/**
 * @vitest-environment jsdom
 */
// #2209: which backend `translationKey`s localize, against the REAL shipped
// bundles. Only a key whose translation is as informative as the API's English
// `detail` replaces it; a generic status key never does, and the specific 422
// for a customized destination is rebuilt from its structured members so it
// still names the destination and the segment.
import { renderHook } from '@testing-library/react';
import { createElement } from 'react';
import type { ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, test, vi } from 'vitest';

vi.unmock('react-i18next');
import resourceEN from '~/i18n/locales/en';
import resourceFR from '~/i18n/locales/fr';
import { createI18nFromResources } from '~/lib/i18n/react-i18n';

import type { SupportedLanguage } from '@org/shared-ts/lib/i18n/shared';

import { useResponseMessageTranslator } from './use-response-message-translator';

const translatorFor = (
	language: SupportedLanguage,
	responseMessageOverrides: Record<string, string> = {},
) => {
	const resource = language === 'en' ? resourceEN : resourceFR;
	const i18n = createI18nFromResources(
		language,
		['response-message', 'posts', 'common'],
		{
			[language]: {
				common: resource.common,
				'response-message': {
					...resource['response-message'],
					...responseMessageOverrides,
				},
				posts: resource.posts,
			},
		},
	);
	const wrapper = ({ children }: { children: ReactNode }) =>
		createElement(I18nextProvider, { i18n }, children);
	return renderHook(() => useResponseMessageTranslator(), { wrapper }).result
		.current;
};

// The staff upload routes load only the global namespaces (no `posts`): the
// too-large sentence must resolve there, never as a raw key (#2421).
const globalOnlyTranslatorFor = (language: SupportedLanguage) => {
	const resource = language === 'en' ? resourceEN : resourceFR;
	const i18n = createI18nFromResources(
		language,
		['common', 'response-message'],
		{
			[language]: {
				common: resource.common,
				'response-message': resource['response-message'],
			},
		},
	);
	const wrapper = ({ children }: { children: ReactNode }) =>
		createElement(I18nextProvider, { i18n }, children);
	return renderHook(() => useResponseMessageTranslator(), { wrapper }).result
		.current;
};

describe('useResponseMessageTranslator with only the global namespaces', () => {
	test.each([
		['en', 'The image exceeds the 1 MB limit.'],
		['fr', 'L’image dépasse la taille maximale de 1 Mo.'],
	] as const)(
		'resolves the too-large sentence in %s, not a key',
		(language, expected) => {
			const translate = globalOnlyTranslatorFor(language);

			expect(translate('upload-file-too-large', { maxBytes: 1_000_000 })).toBe(
				expected,
			);
		},
	);
});

const RENDITION_INVALID = 'publish-rendition-invalid';

describe('useResponseMessageTranslator in French', () => {
	test.each([
		['publication-rendition-locked', 'Cette publication est déjà publiée'],
		[
			'publication-rendition-needs-review',
			'peut-être déjà chez le fournisseur',
		],
		['publication-rendition-superseded', 'Une publication plus récente'],
		['publication-rendition-conflict', 'modifié en même temps'],
		['post-segments-locked', 'Les segments déjà publiés'],
		['provider-disabled', 'Ce fournisseur est désactivé'],
		['post-segment-not-found', 'segment'],
		['post-image-unsupported-type', 'PNG, JPEG ou WEBP'],
		['post-image-animated-unsupported', 'images animées'],
		['post-image-dimensions-invalid', "dimensions de l'image"],
		['post-image-required', 'fichier image est requis'],
		['upload-file-unsupported-type', 'PNG, JPEG, WEBP ou GIF'],
		['user-already-member-of-tenant', 'déjà membre de cette organisation'],
		['pending-invitation-exists', 'invitation en attente existe déjà'],
	])('translates %s, which says as much as the detail', (key, start) => {
		expect(translatorFor('fr')(key, {})).toContain(start);
	});

	// The refusals a form shows next to an input, in the viewer's language.
	test.each([
		['code-already-taken', "Ce code d'espace de travail est déjà pris"],
		['user-already-exists', 'Utilisateur déjà existant'],
		['user-suspended', 'Utilisateur suspendu'],
		[
			'publish-live-publication-exists',
			'Certains comptes ont déjà une publication en cours ou programmée pour ce post',
		],
		['post-not-found', 'Article introuvable'],
		['invalid-email-or-password', 'Email ou mot de passe invalide'],
	])('translates %s, never the API English', (key, expected) => {
		expect(translatorFor('fr')(key, {})).toBe(expected);
	});

	test('an unknown key has no message: the screen says its own sentence', () => {
		expect(translatorFor('fr')('a-key-nobody-translated', {})).toBeUndefined();
	});

	test.each([
		['bad-request'],
		['unauthorized'],
		['forbidden'],
		['not-found'],
		['unprocessable-entity'],
		['internal-server-error'],
		['request-body-validation-failed'],
		['query-parameters-validation-failed'],
		['request-body-missing'],
		['query-parameters-missing'],
	])(
		'%s has no message of its own: the screen says its own sentence',
		(key) => {
			expect(translatorFor('fr')(key, {})).toBeUndefined();
		},
	);

	test.each([
		[
			'SegmentTextTooLong',
			'Bluesky : le texte personnalisé du segment 2 est trop long',
		],
		[
			'SegmentTextBlank',
			'Bluesky : le texte personnalisé du segment 2 est vide',
		],
		['SegmentOutOfRange', 'Bluesky : le segment 2 n’existe plus dans le post'],
	])(
		'builds the %s override problem naming destination and segment',
		(reason, expected) => {
			const message = translatorFor('fr')(RENDITION_INVALID, {
				reason,
				destination: 'Bluesky',
				segmentNumber: 2,
			});

			expect(message).toContain(expected);
		},
	);

	test('keeps the detail when the override problem carries no structured members', () => {
		const translate = translatorFor('fr');

		expect(translate(RENDITION_INVALID, {})).toBeUndefined();
		expect(
			translate(RENDITION_INVALID, { reason: 'SegmentTextTooLong' }),
		).toBeUndefined();
		expect(
			translate(RENDITION_INVALID, {
				reason: 'UnknownAsset',
				destination: 'Bluesky',
			}),
		).toBeUndefined();
	});

	test('tells a role changed meanwhile in French, not with the API English', () => {
		expect(
			translatorFor('fr')('cannot-give-role-with-unheld-permissions', {}),
		).toContain("dont vous n'avez pas toutes les permissions");
	});

	test('names the roles limit from the API detail, in both languages', () => {
		const detail = { detail: 'Cannot assign more than 5 roles' };

		expect(translatorFor('fr')('too-many-roles-for-invitee', detail)).toContain(
			'au plus 5 rôles',
		);
		expect(translatorFor('en')('too-many-roles-for-invitee', detail)).toContain(
			'at most 5 roles',
		);
		expect(
			translatorFor('fr')('too-many-roles-for-invitee', {}),
		).toBeUndefined();
	});

	test('builds the publish-time provider-disabled refusal in French from the structured provider name', () => {
		const translate = translatorFor('fr');

		expect(translate('publish-provider-disabled', {})).toBeUndefined();
		expect(
			translate('publish-provider-disabled', { providerLabel: 'Bluesky' }),
		).toContain("Bluesky est désactivé par l'opérateur");
		expect(translate('provider-disabled', {})).toContain(
			'Ce fournisseur est désactivé',
		);
	});

	test('names the empty follow-up by its number, and keeps the detail without one', () => {
		const translate = translatorFor('fr');

		expect(translate('post-segment-blank', { segmentNumber: 3 })).toContain(
			'Le segment 3 est vide',
		);
		expect(translate('post-segment-blank', {})).toBeUndefined();
	});

	test('names the follow-up image limit it was given, and keeps the detail without one', () => {
		const translate = translatorFor('fr');

		expect(
			translate('post-segment-image-limit-reached', { limit: 4 }),
		).toContain('au plus 4 images');
		expect(translate('post-segment-image-limit-reached', {})).toBeUndefined();
	});

	test('names the place limit of an organisation in both languages, with the singular for 1', () => {
		expect(translatorFor('fr')('tenant-seat-limit-reached', { limit: 5 })).toBe(
			'Limite de 5 personnes atteinte',
		);
		expect(translatorFor('fr')('tenant-seat-limit-reached', { limit: 1 })).toBe(
			'Limite de 1 personne atteinte',
		);
		expect(translatorFor('en')('tenant-seat-limit-reached', { limit: 1 })).toBe(
			'Limit of 1 person reached',
		);
		expect(
			translatorFor('en')('tenant-seat-limit-reached', {}),
		).toBeUndefined();
	});

	test('names the image size limit in Mo from maxBytes, never a raw byte count', () => {
		const translate = translatorFor('fr');

		const message = translate('post-image-too-large', { maxBytes: 16_777_216 });
		expect(translate('upload-file-too-large', { maxBytes: 16_777_216 })).toBe(
			message,
		);
		expect(message).toMatch(/16,7\sMo/);
		expect(message).not.toContain('16777216');
		expect(translate('post-image-too-large', {})).toBeUndefined();
	});

	test('a translation that still has placeholders is treated as untranslated', () => {
		const translate = translatorFor('fr', {
			'post-segments-locked': 'Le segment {{index}} est verrouillé',
		});

		expect(translate('post-segments-locked', {})).toBeUndefined();
	});
});

describe('useResponseMessageTranslator in English', () => {
	test.each([
		['invitation-already-accepted', 'Accepted invitations cannot be revoked'],
		[
			'cannot-give-role-with-unheld-permissions',
			'You cannot give a role that has permissions you do not have',
		],
		[
			'post-segments-locked',
			'Segments that are already published cannot be changed or removed',
		],
	])('%s says our own sentence', (key, expected) => {
		expect(translatorFor('en')(key, {})).toBe(expected);
	});

	test('a generic status key keeps the API detail', () => {
		expect(translatorFor('en')('forbidden', {})).toBeUndefined();
	});

	test('an unknown key keeps the API detail, which is already English', () => {
		expect(translatorFor('en')('a-key-nobody-translated', {})).toBeUndefined();
	});

	test.each(['post-image-too-large', 'upload-file-too-large'])(
		'%s names the size limit from maxBytes, floored like the add-row help',
		(key) => {
			const translate = translatorFor('en');

			expect(translate(key, { maxBytes: 16_777_216 })).toBe(
				'The image exceeds the 16.7 MB limit.',
			);
			expect(translate(key, {})).toBeUndefined();
		},
	);

	test.each([
		['post-segment-blank', { segmentNumber: 3 }],
		[
			RENDITION_INVALID,
			{
				reason: 'SegmentTextTooLong',
				destination: 'Bluesky',
				segmentNumber: 2,
			},
		],
	])('%s keeps the API detail, which is already English', (key, extensions) => {
		expect(translatorFor('en')(key, extensions)).toBeUndefined();
	});
});

// #2653: the API sends the problem key and structured members; the sentence is built
// here in the user's language, so the same refusal reads the same in both.
describe('publish-time content refusals', () => {
	const tooLong = {
		provider: 'mastodon',
		providerLabel: 'Mastodon',
		unit: 'characters',
		actual: 612,
		limit: 500,
	};
	const unsupported = {
		provider: 'bluesky',
		providerLabel: 'Bluesky',
		imageIndex: 2,
		contentType: 'image/gif',
		acceptedImageContentTypes: ['image/jpeg', 'image/png', 'image/webp'],
	};

	test.each([
		[
			'en',
			'publish-content-too-long',
			tooLong,
			'The post text is too long for Mastodon: 612 characters, the limit is 500.',
		],
		[
			'fr',
			'publish-content-too-long',
			tooLong,
			'Le texte du billet est trop long pour Mastodon : 612 caractères, la limite est 500.',
		],
		[
			'en',
			'publish-content-too-long',
			{ ...tooLong, unit: 'bytes', segmentNumber: 2, destination: '@me' },
			'@me: Segment 2: The post text is too long for Mastodon: 612 bytes, the limit is 500.',
		],
		[
			'fr',
			'publish-content-too-long',
			{ ...tooLong, unit: 'bytes', segmentNumber: 2, destination: '@me' },
			'@me : Segment 2 : Le texte du billet est trop long pour Mastodon : 612 octets, la limite est 500.',
		],
		[
			'en',
			'publish-content-empty',
			{},
			'The post text is empty. Write some text or attach media before publishing.',
		],
		[
			'fr',
			'publish-content-empty',
			{ segmentNumber: 3 },
			'Segment 3 : Le segment est vide. Écrivez du texte ou retirez-le.',
		],
		[
			'en',
			'publish-media-required',
			{ provider: 'pixelfed', providerLabel: 'Pixelfed' },
			'Pixelfed posts need at least one image. Attach an image or deselect it.',
		],
		[
			'fr',
			'publish-threads-unsupported',
			{ provider: 'pixelfed', providerLabel: 'Pixelfed' },
			'Pixelfed ne peut pas publier un fil. Retirez les segments en trop ou cette destination.',
		],
		[
			'en',
			'publish-images-too-many',
			{ provider: 'bluesky', providerLabel: 'Bluesky', actual: 5, limit: 4 },
			'The post has too many images for Bluesky: 5 images, the limit is 4.',
		],
		[
			'fr',
			'publish-images-too-many',
			{ provider: 'bluesky', providerLabel: 'Bluesky', actual: 1, limit: 0 },
			"Le billet a trop d'images pour Bluesky : 1 image, la limite est 0.",
		],
		[
			'en',
			'publish-image-unsupported-type',
			unsupported,
			'Image 2 (GIF) is not a type Bluesky accepts. Use JPEG, PNG, or WebP.',
		],
		[
			'fr',
			'publish-image-unsupported-type',
			unsupported,
			"L'image 2 (GIF) n'est pas d'un type accepté par Bluesky. Utilisez JPEG, PNG ou WebP.",
		],
		[
			'en',
			'publish-image-alt-text-required',
			{ provider: 'mastodon', providerLabel: 'Mastodon', imageIndex: 1 },
			'Mastodon needs a description (alt text) on every image: image 1 has none.',
		],
		[
			'fr',
			'publish-provider-disabled',
			{ provider: 'bluesky', providerLabel: 'Bluesky' },
			"Bluesky est désactivé par l'opérateur : retirez cette destination ou réessayez quand il sera réactivé.",
		],
		[
			'en',
			'publish-provider-disabled',
			{ providerLabel: 'Bluesky' },
			'Bluesky is disabled by the operator: deselect this destination or try again once it is enabled.',
		],
	] as const)(
		'builds the %s sentence of %s from its members',
		(language, key, extensions, expected) => {
			expect(translatorFor(language)(key, extensions)).toBe(expected);
		},
	);

	test.each(['en', 'fr'] as const)(
		'names a generic supported type when the accepted list is empty (%s)',
		(language) => {
			const message = translatorFor(language)(
				'publish-image-unsupported-type',
				{
					...unsupported,
					acceptedImageContentTypes: [],
				},
			);

			expect(message).toContain(
				language === 'en'
					? 'Use a supported image type.'
					: "Utilisez un type d'image pris en charge.",
			);
		},
	);

	test.each([
		[
			'publish-content-too-long',
			{ provider: 'mastodon', providerLabel: 'Mastodon' },
		],
		['publish-content-too-long', { ...tooLong, unit: 'furlongs' }],
		[
			'publish-images-too-many',
			{ provider: 'bluesky', providerLabel: 'Bluesky' },
		],
		[
			'publish-image-unsupported-type',
			{ provider: 'bluesky', providerLabel: 'Bluesky' },
		],
		[
			'publish-image-alt-text-required',
			{ provider: 'bluesky', providerLabel: 'Bluesky' },
		],
		['publish-media-required', {}],
		['publish-provider-disabled', {}],
	])(
		'%s keeps the API detail when its members are missing',
		(key, extensions) => {
			expect(translatorFor('en')(key, extensions)).toBeUndefined();
			expect(translatorFor('fr')(key, extensions)).toBeUndefined();
		},
	);
});
