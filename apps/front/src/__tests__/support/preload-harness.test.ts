/**
 * @vitest-environment jsdom
 */
import { describe, expect, test, vi } from 'vitest';

import { addChildrenOf, pathEndsWith, widenOptions } from './preload-harness';

describe('addChildrenOf', () => {
	test('returns the route addChildren bound to that route', () => {
		const addChildren = vi.fn<(children: unknown[]) => void>();
		const add = addChildrenOf({ addChildren });

		add([{ id: 'child' }]);

		expect(add).toBe(addChildren);
		expect(addChildren).toHaveBeenCalledWith([{ id: 'child' }]);
	});
});

describe('widenOptions', () => {
	test('returns the same value under a wider type', () => {
		const value = { id: 'route' };

		expect(widenOptions(value)).toBe(value);
	});
});

const call = (...path: string[]) => ({ path, args: [] });

describe('pathEndsWith', () => {
	test('matches the exact trailing segments', () => {
		expect(
			pathEndsWith(
				call('staff', 'users', 'byTenantId', 'get'),
				'byTenantId',
				'get',
			),
		).toBe(true);
	});

	test('rejects a different tail', () => {
		expect(pathEndsWith(call('staff', 'users', 'get'), 'byRoleId', 'get')).toBe(
			false,
		);
	});

	test('rejects a suffix longer than the path', () => {
		expect(pathEndsWith(call('get'), 'byTenantId', 'get')).toBe(false);
	});

	test('matches the whole path when the suffix is as long as it', () => {
		expect(pathEndsWith(call('users', 'get'), 'users', 'get')).toBe(true);
	});

	test('rejects an empty suffix, which is not a tail', () => {
		expect(pathEndsWith(call('users', 'get'))).toBe(false);
	});
});
