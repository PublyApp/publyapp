import { describe, expect, test } from 'vitest';

import { getActiveSection } from './active-section';

const SUFFIXES = ['activity', 'reports'] as const;

describe('getActiveSection', () => {
	test('returns the suffix the pathname ends with', () => {
		expect(getActiveSection('/staff/dashboard', SUFFIXES, 'overview')).toBe(
			'overview',
		);
		expect(
			getActiveSection('/staff/dashboard/activity', SUFFIXES, 'overview'),
		).toBe('activity');
		expect(
			getActiveSection('/staff/dashboard/reports', SUFFIXES, 'overview'),
		).toBe('reports');
	});

	test('matches a whole path segment, not a suffix fragment', () => {
		expect(
			getActiveSection('/staff/dashboard/activity-log', SUFFIXES, 'overview'),
		).toBe('overview');
	});

	test('returns the fallback when no suffix matches', () => {
		expect(getActiveSection('', SUFFIXES, 'overview')).toBe('overview');
	});

	test('returns the fallback when the suffix list is empty', () => {
		expect(getActiveSection('/anything', [], 'general')).toBe('general');
	});
});
