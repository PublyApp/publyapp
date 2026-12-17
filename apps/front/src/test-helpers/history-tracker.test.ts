import { beforeEach, describe, expect, test } from 'vitest';

import { destroyOpenHistories, registerOpenHistory } from './history-tracker';

beforeEach(destroyOpenHistories);

describe('history tracker', () => {
	test('destroys every registered history, most recent first', () => {
		const destroyed: string[] = [];
		registerOpenHistory({ destroy: () => destroyed.push('first') });
		registerOpenHistory({ destroy: () => destroyed.push('second') });

		destroyOpenHistories();

		expect(destroyed).toEqual(['second', 'first']);
	});

	test('is idempotent once the histories are drained', () => {
		let destroyed = 0;
		registerOpenHistory({ destroy: () => destroyed++ });

		destroyOpenHistories();
		destroyOpenHistories();

		expect(destroyed).toBe(1);
	});
});
