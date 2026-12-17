import { describe, expect, test } from 'vitest';

import { displayRoleDescription, displayRoleName } from './display-role';

const t = (key: string) => `t(${key})`;

describe('default system role display (#2291 M9)', () => {
	test('renders the translated copy for the seeded default role', () => {
		const role = {
			name: 'Default role',
			description: 'Default role with no permissions',
			isDefault: true,
		};

		expect(displayRoleName(role, t)).toBe('t(common:default-role-name)');
		expect(displayRoleDescription(role, t)).toBe(
			't(common:default-role-description)',
		);
	});

	test('keeps a custom role’s own name and description', () => {
		const role = {
			name: 'Support',
			description: 'Read-only support access',
			isDefault: false,
		};

		expect(displayRoleName(role, t)).toBe('Support');
		expect(displayRoleDescription(role, t)).toBe('Read-only support access');
	});

	test('keeps a renamed default role’s own copy', () => {
		const role = {
			name: 'Profil maison',
			description: 'Notre profil par défaut renommé',
			isDefault: true,
		};

		expect(displayRoleName(role, t)).toBe('Profil maison');
		expect(displayRoleDescription(role, t)).toBe(
			'Notre profil par défaut renommé',
		);
	});
});

describe('seeded Owner role display', () => {
	test('translates the seeded full-access role', () => {
		const owner = { name: 'Owner', isDefault: false, isFullAccess: true };

		expect(displayRoleName(owner, t)).toBe('t(common:owner-chip-label)');
	});

	test('keeps a renamed full-access role and a customer role named Owner', () => {
		expect(
			displayRoleName(
				{ name: 'Direction', isDefault: false, isFullAccess: true },
				t,
			),
		).toBe('Direction');
		expect(
			displayRoleName(
				{ name: 'Owner', isDefault: false, isFullAccess: false },
				t,
			),
		).toBe('Owner');
		expect(displayRoleName({ name: 'Owner', isDefault: false }, t)).toBe(
			'Owner',
		);
	});

	test('translates the seeded Owner description, never a customer one', () => {
		const owner = {
			name: 'Owner',
			isDefault: false,
			isFullAccess: true,
			description: 'Organization owner with full access',
		};

		expect(displayRoleDescription(owner, t)).toBe(
			't(common:owner-role-description)',
		);
		expect(
			displayRoleDescription({ ...owner, description: 'Our own words' }, t),
		).toBe('Our own words');
		expect(displayRoleDescription({ ...owner, name: 'Direction' }, t)).toBe(
			'Organization owner with full access',
		);
	});
});
