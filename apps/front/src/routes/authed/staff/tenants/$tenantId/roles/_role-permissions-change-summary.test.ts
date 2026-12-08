import { describe, expect, it } from 'vitest';

import { summarizePermissionChanges } from './_role-permissions-change-summary';

const labels = new Map([['a', 'Alpha']]);

describe('summarizePermissionChanges', () => {
	it('is empty when nothing changed', () => {
		expect(
			summarizePermissionChanges(new Set(['a']), new Set(['a']), labels),
		).toEqual({ changeCount: 0, changeSummary: '' });
	});

	it('lists added then removed keys, falling back to the key as label', () => {
		expect(
			summarizePermissionChanges(new Set(['a', 'b']), new Set(['c']), labels),
		).toEqual({ changeCount: 3, changeSummary: '+Alpha, +b, −c' });
	});
});
