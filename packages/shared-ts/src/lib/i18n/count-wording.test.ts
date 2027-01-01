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

/** Written with a suffix on purpose: a quoted address, not a count. */
const HIDDEN_SUFFIX_EXCEPTIONS = new Set([
	'auth.fr.json:signup-closed-notice',
	'common.fr.json:signup-closed-notice',
]);

/**
 * Counts whose sentence reads the same for one and for many, by key: the
 * number is a limit or a ratio, is always above one, stands before a word
 * the caller supplies, or sits beside an abbreviated unit.
 */
const COUNT_WITHOUT_PLURAL_EXCEPTIONS = new Set([
	'last-n-days',
	'bulk-action-max-count-exceeded',
	'select-up-to-n-items',
	'cannot-select-more-than-n-items',
	'select-all-visible',
	'bulk-action-success',
	'invitations-pending-count-chip',
	'refused-seat-limit',
	'count-of-max',
	'permissions-of-total-granted',
	'showing-first-n-roles',
	'assign-selected-members',
	'invite-import-too-many-role-names',
	'dashboard-heatmap-note-weeks',
	'publish-blocked-too-many-images',
	'publish-blocked-segment-images',
	'aggregator-import-submit',
	'banner-needs-reconnect-plural',
	'banner-imported-cannot-post-plural',
	'banner-needs-attention-plural',
	'jobs-stat-processing',
	'jobs-stat-retrying',
	'jobs-stat-dead-window',
	'jobs-total-processing',
	'jobs-total-retrying',
	'jobs-total-open',
	'jobs-cron-every-n-minutes',
	'jobs-relative-minutes',
	'jobs-relative-hours',
	'jobs-relative-days',
]);

describe('count wording', () => {
	test('no sentence hides its singular and plural in a suffix', () => {
		const hidden = /\p{L}\((?:s|es|e|x|aux|ne)\)|\p{L}[/·]s\b|\(S\)/iu;
		const offenders = catalogues.flatMap(({ name, entries }) =>
			entries
				.filter(
					([key, value]) =>
						hidden.test(value.replace(/http\(s\)|https?:/g, '')) &&
						!HIDDEN_SUFFIX_EXCEPTIONS.has(`${name}:${key}`),
				)
				.map(([key]) => `${name}:${key}`),
		);

		expect(offenders).toEqual([]);
	});

	test('a count in a sentence has its plural forms', () => {
		const offenders = catalogues.flatMap(({ name, entries }) => {
			const keys = new Set(entries.map(([key]) => key));
			return entries
				.filter(
					([key, value]) =>
						value.includes('{{count}}') &&
						!/_(?:one|other)$/.test(key) &&
						!keys.has(`${key}_one`) &&
						!COUNT_WITHOUT_PLURAL_EXCEPTIONS.has(key),
				)
				.map(([key]) => `${name}:${key}`);
		});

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

	test('a plural "other" form never lacks its "one" form', () => {
		const orphans = catalogues.flatMap(({ name, entries }) => {
			const keys = new Set(entries.map(([key]) => key));
			return [...keys]
				.filter(
					(key) =>
						key.endsWith('_other') && !keys.has(key.replace(/_other$/, '_one')),
				)
				.map((key) => `${name}:${key}`);
		});

		expect(orphans).toEqual([]);
	});

	test('deleting an organisation says who can restore it, not that it is irreversible', () => {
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
			expect(english[key]).toMatch(
				/staff member with the right permission can restore/i,
			);
			expect(english[key]).not.toMatch(/undone|irreversible|you can restore/i);
			expect(french[key]).toMatch(/membre du staff autorisé pourra/i);
			expect(french[key]).not.toMatch(/irréversible|annulée|vous pourrez/i);
		}
	});

	test('the organisation identifier has one name in both languages', () => {
		const byLanguage = (language: string) =>
			Object.fromEntries(
				catalogues.find(({ name }) => name === `common.${language}.json`)
					?.entries ?? [],
			);
		const response = (language: string) =>
			Object.fromEntries(
				catalogues.find(
					({ name }) => name === `response-message.${language}.json`,
				)?.entries ?? [],
			);
		const keys = [
			'workspace-slug',
			'workspace-slug-immutable-hint',
			'copy-slug',
			'organization-section-hint',
		];

		for (const key of keys) {
			expect(byLanguage('en')[key]).toMatch(/identifier/i);
			expect(byLanguage('en')[key]).not.toMatch(/slug|code/i);
			expect(byLanguage('fr')[key]).toMatch(/identifiant/i);
			expect(byLanguage('fr')[key]).not.toMatch(/slug|code/i);
		}
		for (const key of [
			'code-already-taken',
			'tenant-code-conflict-cannot-restore',
		]) {
			expect(response('en')[key]).toMatch(/identifier/i);
			expect(response('fr')[key]).toMatch(/identifiant/i);
		}
	});

	test('seats are called places in French', () => {
		const offenders = catalogues
			.filter(({ name }) => name.endsWith('.fr.json'))
			.flatMap(({ name, entries }) =>
				entries
					.filter(([, value]) => /\bsi[èe]ges?\b/i.test(value))
					.map(([key]) => `${name}:${key}`),
			);

		expect(offenders).toEqual([]);
	});

	test('the system notice permissions are announcements in French', () => {
		const offenders = catalogues
			.filter(({ name }) => name.endsWith('.fr.json'))
			.flatMap(({ name, entries }) =>
				entries
					.filter(([, value]) => /\bavis syst[èe]me/i.test(value))
					.map(([key]) => `${name}:${key}`),
			);

		expect(offenders).toEqual([]);
	});
});
