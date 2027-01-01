import { expect, test } from 'vitest';
import enResource from '~/i18n/locales/en';
import frResource from '~/i18n/locales/fr';

import type { AddKind } from './add-items-panel';
import { SHORT_REASONS } from './refusal-reason';

// The panel builds these keys from its kind (`${kind}-title`...), which the
// static key-coverage test cannot see: each kind must have every one of them,
// in both languages, with its plural forms where the text counts.
// A Record, so a new kind is a type error here until it is listed.
const KINDS = Object.keys({
	'add-people': true,
	'link-organizations': true,
	'import-accounts': true,
} satisfies Record<AddKind, true>) as AddKind[];
const TEXTS = [
	'title',
	'description',
	'search-label',
	'search-placeholder',
	'loading',
	'empty',
	'no-result',
	'remove',
	'row',
	'row-present',
	'partly-refused',
	'add-none',
];
const COUNTED = [
	'chosen',
	'caption',
	'all',
	'found',
	'more',
	'add',
	'confirm-title',
	'confirm-description',
	'save-failed-some',
	'leave-description',
];

test.each([
	['en', enResource],
	['fr', frResource],
] as const)(
	'every add panel text exists in %s for every kind',
	(_, resource) => {
		const common = resource.common as Record<string, string>;
		const missing = KINDS.flatMap((kind) => [
			...TEXTS.filter((key) => !(`${kind}-${key}` in common)).map(
				(key) => `${kind}-${key}`,
			),
			...COUNTED.flatMap((key) =>
				['one', 'other']
					.filter(
						(form) =>
							!(`${kind}-${key}_${form}` in common) &&
							// A text that does not change with the count (the billing note) has one form.
							!(`${kind}-${key}` in common),
					)
					.map((form) => `${kind}-${key}_${form}`),
			),
		]);

		expect(missing).toEqual([]);
	},
);

test.each([
	['en', enResource],
	['fr', frResource],
] as const)('every short refusal text exists in %s', (_, resource) => {
	const common = resource.common as Record<string, string>;
	const missing = [
		'refused',
		'refused-masculine',
		...SHORT_REASONS.values(),
	].filter((key) => !(key in common));

	expect(missing).toEqual([]);
});
