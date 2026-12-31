import { expect, test } from 'vitest';

import { needsCare } from './_aggregator-account-text';

const problems = new Set(['a4']);

test('the confirmation warns when one of the chosen has a problem, not for the others', () => {
	expect(needsCare(problems, [{ id: 'a1' }, { id: 'a4' }])).toBe(true);
	expect(needsCare(problems, [{ id: 'a1' }, { id: 'a2' }])).toBe(false);
});

test('it says nothing while the chosen items are not given (the panel before radan-ui 0.34.0, or closed)', () => {
	expect(needsCare(problems)).toBe(false);
	expect(needsCare(problems, [])).toBe(false);
});
