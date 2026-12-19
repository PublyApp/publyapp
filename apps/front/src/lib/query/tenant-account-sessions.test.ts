import { describe, expect, test } from 'vitest';

import type { OwnSessionResult } from '@org/client-ts/models/index';

import { toOwnSessions } from './tenant-account-sessions';

const result = (overrides: Partial<OwnSessionResult>): OwnSessionResult => ({
	id: 'a1',
	...overrides,
});

describe('toOwnSessions', () => {
	test('maps the current flag, the user agent and the last use', () => {
		const lastSeenAt = new Date('2026-12-17T10:00:00Z');
		expect(
			toOwnSessions([
				result({ isCurrent: true, lastSeenAt, userAgent: 'Mozilla/5.0' }),
			]),
		).toEqual([
			{
				id: 'a1',
				isCurrent: true,
				lastActivityAt: lastSeenAt,
				userAgent: 'Mozilla/5.0',
			},
		]);
	});

	test('falls back to the opening time, and to a non-current session', () => {
		const createdAt = new Date('2026-12-01T10:00:00Z');
		expect(toOwnSessions([result({ createdAt })])).toEqual([
			{
				id: 'a1',
				isCurrent: false,
				lastActivityAt: createdAt,
				userAgent: null,
			},
		]);
	});

	test('puts the current session first and keeps the order of the others', () => {
		const ids = toOwnSessions([
			result({ id: 'a' }),
			result({ id: 'b' }),
			result({ id: 'c', isCurrent: true }),
			result({ id: 'd' }),
		]).map((session) => session.id);
		expect(ids).toEqual(['c', 'a', 'b', 'd']);
	});

	test('drops a row without an id; no list is an empty list', () => {
		expect(toOwnSessions([result({ id: null })])).toEqual([]);
		expect(toOwnSessions(undefined)).toEqual([]);
	});
});
