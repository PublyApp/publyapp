import { cn } from '~/lib/utils';

/** One outline chip for a role name: the name truncates with an ellipsis on an
 * inner span (a flex chip cannot), and stays whole in the title and the DOM. */
export const RoleNameChip = ({
	name,
	className,
}: {
	name: string;
	className?: string;
}) => (
	<span
		className={cn(
			'publy-detail-chip publy-detail-chip--outline max-w-full',
			className,
		)}
		title={name}
	>
		<span className="truncate">{name}</span>
	</span>
);

/** The first role whole, then one "+N" chip listing the others in its title. */
export const RoleChips = ({
	roles,
}: {
	roles: readonly { id: string; name: string }[];
}) => {
	const [first, ...others] = roles;
	if (!first) {
		return <span className="text-muted-foreground">—</span>;
	}
	return (
		<div className="flex min-w-0 items-center gap-1">
			<RoleNameChip name={first.name} />
			{others.length > 0 ? (
				<span
					className="publy-detail-chip publy-detail-chip--outline shrink-0"
					title={others.map((role) => role.name).join(', ')}
				>
					+{others.length}
				</span>
			) : null}
		</div>
	);
};
