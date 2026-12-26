import { readdirSync, readFileSync } from 'node:fs';

import { describe, expect, test } from 'vitest';

const JSON_DIR = new URL('./json/', import.meta.url);

const catalogues = readdirSync(JSON_DIR)
	.filter((name) => name.endsWith('.json'))
	.map((name) => ({
		name,
		entries: Object.entries(
			JSON.parse(readFileSync(new URL(name, JSON_DIR), 'utf8')) as Record<
				string,
				string
			>,
		),
	}));

describe('count wording', () => {
	test('no sentence hides its singular and plural behind "(s)"', () => {
		const offenders = catalogues.flatMap(({ name, entries }) =>
			entries
				.filter(([, value]) => /(?<!http)\(s\)/.test(value))
				.map(([key]) => `${name}:${key}`),
		);

		expect(offenders).toEqual([]);
	});

	test('a plural form never lacks its other half', () => {
		const orphans = catalogues.flatMap(({ name, entries }) => {
			const keys = new Set(entries.map(([key]) => key));
			return [...keys]
				.filter(
					(key) =>
						key.endsWith('_one') && !keys.has(key.replace(/_one$/, '_other')),
				)
				.map((key) => `${name}:${key}`);
		});

		expect(orphans).toEqual([]);
	});

	test('deleting an organisation does not claim to be irreversible', () => {
		const english = Object.fromEntries(
			catalogues.find(({ name }) => name === 'common.en.json')?.entries ?? [],
		);
		const french = Object.fromEntries(
			catalogues.find(({ name }) => name === 'common.fr.json')?.entries ?? [],
		);
		const keys = [
			'confirm-delete-tenant-message',
			'bulk-delete-confirm_one',
			'bulk-delete-confirm_other',
		];

		for (const key of keys) {
			expect(english[key]).toMatch(/restore/i);
			expect(english[key]).not.toMatch(/undone|irreversible/i);
			expect(french[key]).toMatch(/restaur/i);
			expect(french[key]).not.toMatch(/irréversible|annulée/i);
		}
	});

	test('the organisation code is one word in both languages', () => {
		const response = (language: string) =>
			JSON.parse(
				readFileSync(
					new URL(`response-message.${language}.json`, JSON_DIR),
					'utf8',
				),
			) as Record<string, string>;

		expect(response('en')['code-already-taken']).toMatch(/identifier/i);
		expect(response('fr')['code-already-taken']).toMatch(/identifiant/i);
	});
});
