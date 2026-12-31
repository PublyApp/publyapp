/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { useStaffRoleUsersQuery } from '~/lib/query/staff-role-users';
import { stubHookResult } from '~/test-helpers/stub-hook-result';

import { StaffRoleUsersList } from './_users-list';

// Only the footer is under test: the list page renders just that.
vi.mock('~/components/list/list-page', () => ({
	ListPage: (props: { footer: ReactNode }) => <div>{props.footer}</div>,
}));

const noop = () => undefined;

const renderList = (selected: string[], mayChangeMembers = true) =>
	render(
		<StaffRoleUsersList
			roleId="r1"
			mayChangeMembers={mayChangeMembers}
			rows={[
				{
					id: 'u1',
					firstName: 'A',
					lastName: 'B',
					email: 'a@example.com',
					avatarUrl: null,
					status: 'Active',
					canBeChanged: true,
				},
			]}
			columns={[]}
			totalCount={5}
			pageIndex={0}
			size={1}
			hasPreviousPage={false}
			hasNextPage
			query={stubHookResult<typeof useStaffRoleUsersQuery>({
				isFetching: false,
				isPending: false,
			})}
			q=""
			sorting={[]}
			selection={{
				selectedIds: new Set(selected),
				onToggle: noop,
				onToggleAll: noop,
			}}
			rowSelection={stubHookResult<
				typeof import('~/components/table/use-row-selection').useRowSelection
			>({})}
			selectedIds={new Set(selected)}
			counts={{ staff: null, invitations: null, roles: null }}
			onSearch={noop}
			onSortingChange={noop}
			onClearSelection={noop}
			onSelectAllVisible={noop}
			onSessionExpired={noop}
			onPageSizeChange={noop}
			onNextPage={noop}
			onPreviousPage={noop}
			onOpen={noop}
			onTeamSelect={noop}
		/>,
	);

describe('staff role users list pager', () => {
	afterEach(cleanup);

	test('is locked while rows are ticked', () => {
		renderList(['u1']);
		const next = screen.getByTestId(
			'staff-role-users-table-next-page',
		) as HTMLButtonElement;
		expect(next.disabled).toBe(true);
	});

	test('is free when nothing is ticked', () => {
		renderList([]);
		const next = screen.getByTestId(
			'staff-role-users-table-next-page',
		) as HTMLButtonElement;
		expect(next.disabled).toBe(false);
	});

	test('offers no bulk bar when the viewer may not change who holds the role', () => {
		renderList(['u1'], false);

		expect(screen.queryByTestId('floating-selection-bar')).toBeNull();
	});
});
