/** Role names as one outline chip, or a dash when there are none. */
export const MemberRolesChip = ({ roles }: { roles: string[] }) =>
	roles.length > 0 ? (
		<span className="publy-detail-chip publy-detail-chip--outline">
			{roles.join(', ')}
		</span>
	) : (
		<span className="text-muted-foreground">—</span>
	);
