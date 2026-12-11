import { describe, expect, test } from 'vitest';

import { lifecycleConfirmTone } from './lifecycle-action-variant';

describe('lifecycleConfirmTone', () => {
	test.each([
		['suspend', 'danger'],
		['remove', 'danger'],
		['delete', 'danger'],
		['reactivate', 'primary'],
		[null, 'danger'],
	] as const)('%s confirms in the %s tone', (action, tone) => {
		expect(lifecycleConfirmTone(action)).toBe(tone);
	});
});
