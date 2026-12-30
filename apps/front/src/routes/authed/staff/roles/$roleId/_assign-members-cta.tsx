import { AddPeopleCta } from '~/components/add-panel/add-people-cta';

import type { AssignMembers } from './_use-assign-members';

export const AssignMembersCta = ({ assign }: { assign: AssignMembers }) => (
	<AddPeopleCta flow={assign} testId="staff-role-add-members" />
);
