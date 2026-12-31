import { useAddPeopleFlow } from '~/components/add-panel/use-add-people-flow';

import { useCanAssignStaffRoleMembers } from './_assign-permission';

export const useAssignMembers = (options: {
	isFlagOn: boolean;
	mayGive: boolean;
	onOpenChange: (isOpen: boolean) => void;
}) => {
	const { mayGive, ...flow } = options;
	const holdsPermissions = useCanAssignStaffRoleMembers();
	return useAddPeopleFlow({ ...flow, canAssign: holdsPermissions && mayGive });
};

export type AssignMembers = ReturnType<typeof useAssignMembers>;
