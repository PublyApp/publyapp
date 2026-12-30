import { useAddPeopleFlow } from '~/components/add-panel/use-add-people-flow';

import { useCanAssignStaffRoleMembers } from './_assign-permission';

export const useAssignMembers = (options: {
	isFlagOn: boolean;
	onOpenChange: (isOpen: boolean) => void;
}) =>
	useAddPeopleFlow({ ...options, canAssign: useCanAssignStaffRoleMembers() });

export type AssignMembers = ReturnType<typeof useAssignMembers>;
