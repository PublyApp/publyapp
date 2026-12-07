import { Link } from '@tanstack/react-router';
import { PersonAvatar } from '~/components/ui/person-avatar';
import { StatusPill } from '~/components/ui/product-page';
import { statusPillTone } from '~/components/ui/status-tone';

import { formatTenantUserStatusLabel } from './_tenant-display';

type MemberPerson = {
	displayName: string;
	email: string;
	avatarUrl?: string | null;
};

const ROW_CLASS = 'flex min-w-0 items-center gap-2.5';
const NAME_CLASS = 'block truncate text-[13px] font-medium';

/** Avatar, name and e-mail; the name class is the only thing the plain and
 * linked variants change. */
const IdentityBody = ({
	person,
	nameClassName,
}: {
	person: MemberPerson;
	nameClassName: string;
}) => (
	<>
		<PersonAvatar name={person.displayName} avatarUrl={person.avatarUrl} />
		<span className="min-w-0 space-y-0.5">
			<span className={nameClassName} title={person.displayName}>
				{person.displayName}
			</span>
			<span
				className="block truncate text-xs text-muted-foreground"
				title={person.email}
			>
				{person.email}
			</span>
		</span>
	</>
);

/** The member identity cell without a link (read-only lists). */
export const MemberIdentity = ({ person }: { person: MemberPerson }) => (
	<div className={ROW_CLASS}>
		<IdentityBody
			person={person}
			nameClassName={`${NAME_CLASS} text-foreground`}
		/>
	</div>
);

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
		className={`${ROW_CLASS} no-underline`}
	>
		<IdentityBody
			person={person}
			nameClassName={`publy-record-link ${NAME_CLASS}`}
		/>
	</Link>
);

/** Role names as one outline chip, or a dash when there are none. */
export const MemberRolesChip = ({ roles }: { roles: string[] }) =>
	roles.length > 0 ? (
		<span className="publy-detail-chip publy-detail-chip--outline">
			{roles.join(', ')}
		</span>
	) : (
		<span className="text-muted-foreground">—</span>
	);

/** The translated user status pill. */
export const MemberStatusPill = ({
	status,
	t,
}: {
	status: string | null;
	t: (key: string) => string;
}) => (
	<StatusPill tone={statusPillTone(status)}>
		{formatTenantUserStatusLabel(status, t)}
	</StatusPill>
);
