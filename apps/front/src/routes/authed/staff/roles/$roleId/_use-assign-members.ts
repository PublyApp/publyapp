import { useState } from 'react';
import { useDrawerHistory } from '~/lib/url-state/use-drawer-history';

import { useCanAssignStaffRoleMembers } from './_assign-permission';

/** The add-members panel of a staff role, seen from every tab of the role: the
 * URL flag decides if it is open, the permission decides if it exists, and
 * choices not yet saved make a Back ask first (the panel asks for its own ways
 * out). Opening PUSHES an entry, so Back closes the panel and keeps the page. */
export const useAssignMembers = ({
	isFlagOn,
	onOpenChange,
}: {
	isFlagOn: boolean;
	onOpenChange: (isOpen: boolean) => void;
}) => {
	const canAssign = useCanAssignStaffRoleMembers();
	const [choices, setChoices] = useState(0);
	const isOpen = canAssign && isFlagOn;
	const history = useDrawerHistory({
		isOpen,
		isDirty: choices > 0,
		onOpenChange,
	});

	return {
		canAssign,
		choices,
		isOpen,
		setOpen: history.setOpen,
		setChoices,
		dialogs: history.dialogs,
	};
};

export type AssignMembers = ReturnType<typeof useAssignMembers>;
