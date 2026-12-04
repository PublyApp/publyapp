import { describe, expect, test } from 'vitest';
import { z } from 'zod';

import { createI18nFromResources } from './react-i18n';
import { getZodForI18n } from './zod-for-i18n';

const buildInstance = (language: 'en' | 'fr', resolvedLanguage?: string) => {
	const instance = createI18nFromResources(language, [], {});
	if (resolvedLanguage !== undefined) {
		instance.language = resolvedLanguage;
	}
	return instance;
};

const firstMessage = (
	schema: z.ZodType,
	input: unknown,
): string | undefined => {
	const result = schema.safeParse(input);
	return result.success ? undefined : result.error.issues[0]?.message;
};

describe('getZodForI18n', () => {
	test.each(['en', 'fr'] as const)(
		'keeps the supported locale %s',
		(language) => {
			expect(getZodForI18n(buildInstance(language)).locale).toBe(language);
		},
	);

	test.each(['de', '', 'en-US'])(
		'falls back to the supported default for %s',
		(language) => {
			expect(getZodForI18n(buildInstance('en', language)).locale).toBe('en');
		},
	);

	test('installs the bound locale on the zod namespace', () => {
		getZodForI18n(buildInstance('fr'));

		expect(firstMessage(z.string().min(3), 'ab')).toBe(
			'Trop petit : chaîne de caractères doit avoir >=3 caractères',
		);
	});

	test('exposes the instance translator', () => {
		expect(getZodForI18n(buildInstance('fr')).t('a-key')).toBe('a-key');
	});
});
