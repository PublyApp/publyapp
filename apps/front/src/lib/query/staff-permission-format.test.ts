import { describe, expect, test } from 'vitest';

import { formatModuleLabel } from './staff-permission-format';

describe('formatModuleLabel', () => {
	test('capitalizes every word of a single-segment key', () => {
		expect(formatModuleLabel('posts')).toBe('Posts');
	});

	test('turns underscores and hyphens into word separators', () => {
		expect(formatModuleLabel('audit_logs')).toBe('Audit Logs');
		expect(formatModuleLabel('user-roles')).toBe('User Roles');
		expect(formatModuleLabel('audit_logs-billing')).toBe('Audit Logs Billing');
	});

	test('trims surrounding whitespace', () => {
		expect(formatModuleLabel('  billing  ')).toBe('Billing');
	});

	test('returns an empty label for an empty key', () => {
		expect(formatModuleLabel('')).toBe('');
	});
});
