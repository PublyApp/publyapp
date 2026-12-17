import { Link } from '@tanstack/react-router';
import {
	MEMBER_NAME_CLASS,
	MEMBER_ROW_CLASS,
	MemberIdentityBody,
	type MemberPerson,
} from '~/components/members/member-identity';

/** The member identity cell linking to the staff tenant-user page. */
export const MemberIdentityLink = ({
	person,
	tenantId,
	userId,
}: {
	person: MemberPerson;
	tenantId: string;
	userId: string;
}) => (
	<Link
		to="/staff/tenants/$tenantId/users/$userId"
		params={{ tenantId, userId }}
		className={`${MEMBER_ROW_CLASS} no-underline`}
	>
		<MemberIdentityBody
			person={person}
			nameClassName={`publy-record-link ${MEMBER_NAME_CLASS}`}
		/>
	</Link>
);
