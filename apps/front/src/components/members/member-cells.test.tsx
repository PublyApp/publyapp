/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';

import { MemberIdentity } from './member-identity';
import { MemberRolesChip } from './member-roles-chip';
import { MemberStatusPill } from './member-status-pill';

afterEach(cleanup);

describe('member cells', () => {
	test('identity shows name and e-mail', () => {
		render(<MemberIdentity person={{ displayName: 'Ada', email: 'a@x.io' }} />);
		expect(screen.getByText('Ada')).toBeTruthy();
		expect(screen.getByText('a@x.io')).toBeTruthy();
	});

	test('roles chip shows one chip per role, dash when empty', () => {
		const { rerender } = render(<MemberRolesChip roles={['A', 'B']} />);
		expect(screen.getByText('A')).toBeTruthy();
		expect(screen.getByText('B')).toBeTruthy();
		rerender(<MemberRolesChip roles={[]} />);
		expect(screen.getByText('—')).toBeTruthy();
	});

	test('status pill renders the translated label', () => {
		render(<MemberStatusPill status="Suspended" t={(k) => `t:${k}`} />);
		expect(screen.getByText('t:status-suspended')).toBeTruthy();
	});
});
