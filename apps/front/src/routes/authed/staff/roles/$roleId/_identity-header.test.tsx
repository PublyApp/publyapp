/**
 * @vitest-environment jsdom
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { StaffRoleDetails } from '~/lib/query/staff-roles';

vi.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('@tanstack/react-router', () => ({
	Link: ({ children, to }: { children: ReactNode; to: string }) => (
		<a href={to}>{children}</a>
	),
}));

import { StaffRoleIdentityHeader } from './_identity-header';

afterEach(cleanup);

const details: StaffRoleDetails = {
	id: 'role-1',
	name: 'Regional support coordinators and onboarding reviewers',
	description: 'A long description',
	isFullAccess: false,
	userAccountCount: 3,
	icon: 'shield',
	iconTone: 'blue',
};

describe('StaffRoleIdentityHeader', () => {
	test('stacks on a phone: the name wraps and the buttons come after it', () => {
		render(
			<StaffRoleIdentityHeader
				details={details}
				roleId="role-1"
				assignedCount={2}
				onEdit={() => {}}
			/>,
		);

		const header = screen.getByTestId('staff-role-identity-header');
		const title = screen.getByRole('heading', { level: 1 });
		const edit = screen.getByTestId('staff-role-edit-button');

		expect(header.className).toContain('flex-col');
		expect(header.className).toContain('@xl:flex-row');
		expect(title.textContent).toBe(details.name);
		expect(title.className).toContain('break-words');
		expect(title.className).not.toMatch(/(^|\s)truncate/);
		expect(
			title.compareDocumentPosition(edit) & Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
	});

	test('shows the add-members button in the header only when it can open', () => {
		const onAssign = vi.fn<() => void>();
		const { rerender } = render(
			<StaffRoleIdentityHeader
				details={details}
				roleId="role-1"
				assignedCount={2}
				onAssign={onAssign}
			/>,
		);

		fireEvent.click(screen.getByTestId('staff-role-add-members'));
		expect(onAssign).toHaveBeenCalledTimes(1);

		rerender(
			<StaffRoleIdentityHeader
				details={details}
				roleId="role-1"
				assignedCount={2}
			/>,
		);
		expect(screen.queryByTestId('staff-role-add-members')).toBeNull();
	});
});
