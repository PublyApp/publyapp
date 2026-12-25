import { useState } from 'react';
import type { StaffTenantRoleRow } from '~/lib/query/staff-tenant-roles';
import { useDrawerHistory } from '~/lib/url-state/use-drawer-history';

import type { StaffTenantRolesSearchParams } from './_roles-search-params';

type UseRoleDrawersArgs = {
	search: StaffTenantRolesSearchParams;
	rows: StaffTenantRoleRow[];
	/** Replace-navigate to `next`. */
	applySearch: (next: StaffTenantRolesSearchParams) => void;
	/** Push-navigate to `next`: opening a drawer adds the entry Back closes. */
	pushSearch: (next: StaffTenantRolesSearchParams) => void;
	navigateToRole: (roleId: string) => void;
	isCreateFormDirty: boolean;
};

export type RoleDrawers = ReturnType<typeof useRoleDrawers>;

/** The create (`?new=1`) and quick-edit (`?edit=<id>`) drawers of the tenant
 * roles list. They are mutually exclusive: opening one clears the other. */
export const useRoleDrawers = ({
	search,
	rows,
	applySearch,
	pushSearch,
	navigateToRole,
	isCreateFormDirty,
}: UseRoleDrawersArgs) => {
	const [isEditFormDirty, setIsEditFormDirty] = useState(false);
	const editRoleId = search.edit;

	// The drawer edits a row the list already carries, so opening it costs no
	// request. An id that names no loaded row, or the full-access system role
	// (never editable), leaves it shut.
	const editingRole = rows.find(
		(row) => row.id === editRoleId && row.isFullAccess !== true,
	);
	const isEditOpen = editingRole !== undefined;
	// Keep the last edited row so the drawer stays mounted through its close
	// animation. State (not a ref): the render reads it.
	const [lastEditedRole, setLastEditedRole] =
		useState<StaffTenantRoleRow | null>(null);
	if (editingRole && editingRole !== lastEditedRole) {
		setLastEditedRole(editingRole);
	}

	const editDrawer = useDrawerHistory({
		// The URL flag: `isEditOpen` waits for the rows.
		isOpen: editRoleId !== undefined,
		isDirty: isEditOpen && isEditFormDirty,
		// Only ever closes: `openEdit` below opens it for a given row.
		onOpenChange: () => applySearch({ ...search, edit: undefined }),
		// A filter, a sort or a page size keeps the drawer and its text.
		keepsOpen: ({ current, next }) =>
			next.pathname === current.pathname &&
			(next.search as StaffTenantRolesSearchParams).edit === editRoleId,
	});

	const createDrawer = useDrawerHistory({
		isOpen: search.new === 1,
		isDirty: isCreateFormDirty,
		onOpenChange: (isOpen) =>
			isOpen
				? pushSearch({ ...search, new: 1, edit: undefined })
				: applySearch({ ...search, new: undefined }),
	});

	return {
		isCreateOpen: search.new === 1,
		setCreateOpen: createDrawer.setOpen,
		onCreateSaved: (roleId: string): void =>
			createDrawer.setOpen(
				false,
				roleId ? () => navigateToRole(roleId) : undefined,
			),
		// Handed to the column factory during render: free of refs on purpose.
		openEdit: (role: StaffTenantRoleRow): void =>
			pushSearch({ ...search, edit: role.id, new: undefined }),
		edit: {
			isOpen: isEditOpen,
			role: editingRole ?? lastEditedRole,
			setOpen: editDrawer.setOpen,
			onDirtyChange: (isDirty: boolean): void => {
				if (editDrawer.isCurrent()) {
					setIsEditFormDirty(isDirty);
				}
			},
		},
		// At most one drawer is open, so at most one prompt waits.
		prompt: createDrawer.dialogs.isNavigationBlocked
			? createDrawer.dialogs
			: editDrawer.dialogs,
	};
};
