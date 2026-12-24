import { describe, expect, test } from 'vitest';

import en from './json/common.en.json';
import fr from './json/common.fr.json';

/**
 * Keys the staff organization-user screens (search box, empty states, table
 * label) read. Tenants are called "organizations" everywhere in the staff UI,
 * so none of these values may fall back to "companies" / "entreprises" /
 * "sociétés".
 */
const STAFF_ORGANIZATION_KEYS = [
	'organizations',
	'search-tenants',
	'no-matching-organizations',
	'no-organizations-found',
] as const;

const FORBIDDEN_TERMS = /compan|entreprise|soci[ée]t[ée]/i;

describe('staff organization wording', () => {
	test.each(STAFF_ORGANIZATION_KEYS)(
		'%s reads as an organization in EN and FR',
		(key) => {
			const englishValue: unknown = en[key];
			const frenchValue: unknown = fr[key];

			expect(englishValue).toEqual(expect.any(String));
			expect(frenchValue).toEqual(expect.any(String));
			expect(englishValue).toMatch(/organi[sz]ation/i);
			expect(frenchValue).toMatch(/organisation/i);
			expect(englishValue).not.toMatch(FORBIDDEN_TERMS);
			expect(frenchValue).not.toMatch(FORBIDDEN_TERMS);
		},
	);
});
