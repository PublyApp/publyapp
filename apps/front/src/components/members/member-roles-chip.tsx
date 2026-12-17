/** One outline chip per role (wrapping inside the cell), or a dash when there are none. */
export const MemberRolesChip = ({ roles }: { roles: string[] }) =>
	roles.length > 0 ? (
		<span className="flex min-w-0 flex-wrap gap-1">
			{roles.map((role) => (
				<span
					key={role}
					className="publy-detail-chip publy-detail-chip--outline"
				>
					{role}
				</span>
			))}
		</span>
	) : (
		<span className="text-muted-foreground">—</span>
	);
