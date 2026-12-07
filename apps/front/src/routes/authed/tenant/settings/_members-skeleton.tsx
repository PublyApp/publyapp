import { Bone } from '@radandevist/radan-ui/bone';

// Stable placeholder identities (array-index keys are banned).
const SKELETON_ROW_KEYS = ['sk-1', 'sk-2', 'sk-3', 'sk-4', 'sk-5'] as const;

const ROW_GRID = 'grid grid-cols-[2fr_1fr_1fr_1fr] items-center gap-4';

/** Table-shaped placeholder shown while a members list loads: a header row
 * and five rows of the same four-column layout as the real tables. */
export const MembersTableSkeleton = ({ testId }: { testId: string }) => (
	<div className="space-y-3" data-testid={testId}>
		<div className={ROW_GRID}>
			<Bone className="h-3 w-20" />
			<Bone className="h-3 w-16" />
			<Bone className="h-3 w-16" />
			<Bone className="h-3 w-14" />
		</div>
		{SKELETON_ROW_KEYS.map((key) => (
			<div key={key} className={ROW_GRID}>
				<div className="flex items-center gap-2.5">
					<Bone className="size-8 rounded-full" />
					<div className="flex-1 space-y-1.5">
						<Bone className="h-3 w-2/5" />
						<Bone className="h-3 w-3/5" />
					</div>
				</div>
				<Bone className="h-5 w-3/4" />
				<Bone className="h-5 w-3/4" />
				<Bone className="h-5 w-2/3" />
			</div>
		))}
	</div>
);
