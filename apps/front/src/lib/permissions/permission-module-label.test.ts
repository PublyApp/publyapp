import { describe, expect, test } from 'vitest';
import en from '~/i18n/locales/en';
import fr from '~/i18n/locales/fr';

import {
	permissionModuleLabelKey,
	translatePermissionModuleLabel,
} from './permission-module-label';

// Module keys shown as group labels on the role and permission screens.
const MODULE_KEYS = [
	'analytics',
	'approvals',
	'audit_logs',
	'billing',
	'calendar',
	'channels',
	'invitations',
	'jobs',
	'media',
	'members',
	'modules',
	'permissions',
	'posts',
	'projects',
	'roles',
	'settings',
	'socialaccounts',
	'system_notices',
	'tenants',
	'uploads',
	'users',
] as const;

describe('permission module labels', () => {
	test('falls back to the readable module key when no label exists', () => {
		const t = (key: string) => key;

		expect(translatePermissionModuleLabel('audit_logs', t)).toBe('Audit Logs');
		expect(translatePermissionModuleLabel('  billing  ', t)).toBe('Billing');
		expect(translatePermissionModuleLabel('', t)).toBe('');
	});

	test('every module key has a non-empty English and French label', () => {
		const enCommon: Record<string, string> = en.common;
		const frCommon: Record<string, string> = fr.common;

		for (const moduleKey of MODULE_KEYS) {
			const labelKey = permissionModuleLabelKey(moduleKey);

			expect(
				(enCommon[labelKey] ?? '').trim().length,
				`EN label for ${moduleKey}`,
			).toBeGreaterThan(0);
			expect(
				(frCommon[labelKey] ?? '').trim().length,
				`FR label for ${moduleKey}`,
			).toBeGreaterThan(0);
		}
	});
});
