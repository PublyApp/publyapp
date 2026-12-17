import { describe, expect, test } from 'vitest';

import { getCachedNumberFormat } from './number-format';

describe('getCachedNumberFormat', () => {
	test('reuses one formatter per locale and option set', () => {
		expect(getCachedNumberFormat('fr')).toBe(getCachedNumberFormat('fr'));
		expect(getCachedNumberFormat('fr', { style: 'percent' })).toBe(
			getCachedNumberFormat('fr', { style: 'percent' }),
		);
	});

	test('keeps distinct formatters for distinct locales', () => {
		expect(getCachedNumberFormat('en')).not.toBe(getCachedNumberFormat('fr'));
	});

	test('keeps distinct formatters for distinct options', () => {
		expect(getCachedNumberFormat('en')).not.toBe(
			getCachedNumberFormat('en', { style: 'percent' }),
		);
	});

	test('formats like a freshly built Intl.NumberFormat', () => {
		expect(getCachedNumberFormat('en').format(1234.5)).toBe(
			new Intl.NumberFormat('en').format(1234.5),
		);
		expect(
			getCachedNumberFormat('en', {
				style: 'percent',
				maximumFractionDigits: 1,
			}).format(0.125),
		).toBe(
			new Intl.NumberFormat('en', {
				style: 'percent',
				maximumFractionDigits: 1,
			}).format(0.125),
		);
	});
});
