/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { MemberIdentity } from './member-identity';
import { MemberRolesChip } from './member-roles-chip';
import { MemberStatusPill } from './member-status-pill';

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) =>
			({
				'common:owner-chip-label': 'Propriétaire',
				'common:default-role-name': 'Rôle par défaut',
			})[key] ?? key,
	}),
}));

afterEach(cleanup);

const role = (
	name: string,
	flags: { isDefault?: boolean; isFullAccess?: boolean } = {},
) => ({
	id: `id-${name}`,
	name,
	isDefault: flags.isDefault ?? false,
	isFullAccess: flags.isFullAccess ?? false,
});

describe('member cells', () => {
	test('identity shows name and e-mail', () => {
		render(<MemberIdentity person={{ displayName: 'Ada', email: 'a@x.io' }} />);
		expect(screen.getByText('Ada')).toBeTruthy();
		expect(screen.getByText('a@x.io')).toBeTruthy();
	});

	test('an address as name offers a line break after the @ and keeps its text', () => {
		render(
			<MemberIdentity person={{ displayName: 'ada@x.io', email: 'sent' }} />,
		);
		const name = screen.getByTitle('ada@x.io');
		expect(name.textContent).toBe('ada@x.io');
		expect(name.querySelectorAll('wbr')).toHaveLength(1);
	});

	test('roles chip shows one chip per role, dash when empty', () => {
		const { rerender } = render(
			<MemberRolesChip roles={[role('A'), role('B')]} />,
		);
		expect(screen.getByText('A')).toBeTruthy();
		expect(screen.getByText('B')).toBeTruthy();
		rerender(<MemberRolesChip roles={[]} />);
		expect(screen.getByText('—')).toBeTruthy();
	});

	test('roles chip names the seeded Owner and default roles, never a customer role', () => {
		render(
			<MemberRolesChip
				roles={[
					role('Owner', { isFullAccess: true }),
					role('Default role', { isDefault: true }),
					role('Owner'),
				]}
			/>,
		);

		expect(screen.getByText('Propriétaire')).toBeTruthy();
		expect(screen.getByText('Rôle par défaut')).toBeTruthy();
		// A role a customer named "Owner" keeps its name.
		expect(screen.getByText('Owner')).toBeTruthy();
	});

	test('status pill renders the translated label', () => {
		render(<MemberStatusPill status="Suspended" t={(k) => `t:${k}`} />);
		expect(screen.getByText('t:status-suspended')).toBeTruthy();
	});
});
