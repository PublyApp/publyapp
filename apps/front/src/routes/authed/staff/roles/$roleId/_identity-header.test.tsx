/**
 * @vitest-environment jsdom
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { StaffRoleDetails } from '~/lib/query/staff-roles';
import { stubHookResult } from '~/test-helpers/stub-hook-result';

vi.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('@tanstack/react-router', () => ({
	Link: ({ children, to }: { children: ReactNode; to: string }) => (
		<a href={to}>{children}</a>
	),
}));

import { StaffRoleIdentityHeader } from './_identity-header';
import type { useAssignMembers } from './_use-assign-members';

const holds = vi.hoisted(() => ({ value: true }));

vi.mock('~/lib/permissions/use-holds-all-staff-permissions', () => ({
	useHoldsAllStaffPermissions: () => holds.value,
	useIsFullAccessStaff: () => true,
}));

afterEach(() => {
	cleanup();
	holds.value = true;
});

const details: StaffRoleDetails = {
	id: 'role-1',
	name: 'Regional support coordinators and onboarding reviewers',
	description: 'A long description',
	isFullAccess: false,
	mayGive: true,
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

	test('shows the add-members button in the header, from the flow', () => {
		const setOpen = vi.fn<(isOpen: boolean) => void>();
		render(
			<StaffRoleIdentityHeader
				details={details}
				roleId="role-1"
				assignedCount={2}
				assign={stubHookResult<typeof useAssignMembers>({
					canAssign: true,
					setOpen,
				})}
			/>,
		);

		fireEvent.click(screen.getByTestId('staff-role-add-members'));
		expect(setOpen).toHaveBeenCalledWith(true);
	});

	test('has no add-members button without the permissions', () => {
		render(
			<StaffRoleIdentityHeader
				details={details}
				roleId="role-1"
				assignedCount={2}
				assign={stubHookResult<typeof useAssignMembers>({ canAssign: false })}
			/>,
		);

		expect(screen.queryByTestId('staff-role-add-members')).toBeNull();
	});

	test('offers no edit button to a viewer without the update permission', () => {
		holds.value = false;
		render(
			<StaffRoleIdentityHeader
				details={details}
				roleId="role-1"
				assignedCount={2}
				onEdit={() => {}}
			/>,
		);

		expect(screen.queryByTestId('staff-role-edit-button')).toBeNull();
	});
});
