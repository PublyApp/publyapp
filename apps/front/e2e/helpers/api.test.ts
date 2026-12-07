import { describe, expect, test } from 'vitest';

import { API_BASE_URL, isApiPath } from './api';

describe('isApiPath', () => {
	test('matches the API origin and the exact path, ignoring the query', () => {
		expect(isApiPath(`${API_BASE_URL}/users?limit=25`, '/users')).toBe(true);
	});

	test('rejects another origin', () => {
		expect(isApiPath('https://front.localhost/users', '/users')).toBe(false);
	});

	test('rejects a sub-path that only starts with the expected one', () => {
		expect(isApiPath(`${API_BASE_URL}/users/1`, '/users')).toBe(false);
	});

	test('requires the exact trailing slash', () => {
		expect(isApiPath(`${API_BASE_URL}/users/`, '/users')).toBe(false);
	});
});
