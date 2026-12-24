import type { ComponentProps, ReactNode } from 'react';
import { PersonAvatar } from '~/components/ui/person-avatar';

export type MemberPerson = {
	displayName: string;
	email: string;
	avatarUrl?: string | null;
};

export const MEMBER_ROW_CLASS = 'flex min-w-0 items-center gap-2.5';
export const MEMBER_NAME_CLASS = 'block truncate text-[13px] font-medium';

/** The name with a break offered after each « @ », so an address that wraps never cuts a word. */
const withBreakAfterAt = (name: string) =>
	name
		.split('@')
		.flatMap((part, index) =>
			index === 0 ? [part] : ['@', <wbr key={index} />, part],
		);

/** Avatar, name and e-mail; the name class is the only thing the plain and
 * linked variants change. */
export const MemberIdentityBody = ({
	person,
	nameClassName,
	avatarSize,
	detailClassName = 'truncate',
	children,
}: {
	person: MemberPerson;
	nameClassName: string;
	avatarSize?: ComponentProps<typeof PersonAvatar>['size'];
	detailClassName?: string;
	/** An extra line under the e-mail. */
	children?: ReactNode;
}) => (
	<>
		<PersonAvatar
			name={person.displayName}
			avatarUrl={person.avatarUrl}
			size={avatarSize}
		/>
		<span className="min-w-0 space-y-0.5">
			<span className={nameClassName} title={person.displayName}>
				{withBreakAfterAt(person.displayName)}
			</span>
			<span
				className={`block text-xs font-normal text-muted-foreground ${detailClassName}`}
				title={person.email}
			>
				{person.email}
			</span>
			{children}
		</span>
	</>
);

/** The member identity cell without a link (read-only lists). */
export const MemberIdentity = ({
	person,
	children,
}: {
	person: MemberPerson;
	children?: ReactNode;
}) => (
	<div className={MEMBER_ROW_CLASS}>
		<MemberIdentityBody
			person={person}
			nameClassName={`${MEMBER_NAME_CLASS} text-foreground`}
		>
			{children}
		</MemberIdentityBody>
	</div>
);
