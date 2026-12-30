import { useAddPeopleFlow } from '~/components/add-panel/use-add-people-flow';

import { useCanAssignTenantRoleMembers } from './_assign-permission';

export const useAssignMembers = (options: {
	isFlagOn: boolean;
	onOpenChange: (isOpen: boolean) => void;
}) =>
	useAddPeopleFlow({ ...options, canAssign: useCanAssignTenantRoleMembers() });

export type AssignMembers = ReturnType<typeof useAssignMembers>;
