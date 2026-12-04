import { describe, expect, test } from 'vitest';
import { problemFailure } from '~/lib/testing/problem-failure';

import { classifyRouteFailure } from './classify-route-failure';

describe('classifyRouteFailure', () => {
	test('maps a 404 problem to not-found', () => {
		expect(classifyRouteFailure(problemFailure(404))).toBe('not-found');
	});

	test('maps a 400 carrying the malformed-id key to not-found', () => {
		expect(classifyRouteFailure(problemFailure(400, 'malformed-id'))).toBe(
			'not-found',
		);
	});

	test('does not treat another 400 as not-found', () => {
		expect(classifyRouteFailure(problemFailure(400, 'other'))).toBe('failed');
		expect(classifyRouteFailure(problemFailure(400))).toBe('failed');
	});

	test('maps a 403 problem to forbidden', () => {
		expect(classifyRouteFailure(problemFailure(403))).toBe('forbidden');
	});

	test('maps a remaining problem, validation or network failure to failed', () => {
		expect(classifyRouteFailure(problemFailure(500))).toBe('failed');
		expect(
			classifyRouteFailure({
				kind: 'validation',
				status: 422,
				translationKey: undefined,
				detail: undefined,
				title: undefined,
				fieldErrors: { email: ['invalid'] },
			}),
		).toBe('failed');
		expect(classifyRouteFailure(new TypeError('Failed to fetch'))).toBe(
			'failed',
		);
	});

	test('maps an abort or an unshaped error to unclassified', () => {
		expect(classifyRouteFailure({ kind: 'abort' })).toBe('unclassified');
		expect(classifyRouteFailure(new Error('boom'))).toBe('unclassified');
		expect(classifyRouteFailure(undefined)).toBe('unclassified');
		expect(classifyRouteFailure('nope')).toBe('unclassified');
	});

	test('accepts a raw error shape the API client throws', () => {
		expect(
			classifyRouteFailure({ responseStatusCode: 404, title: 'Missing' }),
		).toBe('not-found');
		expect(
			classifyRouteFailure({ status: 400, translationKey: 'malformed-id' }),
		).toBe('not-found');
	});
});
