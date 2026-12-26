import { Bone } from '@radandevist/radan-ui/bone';

/** The signed-in user's avatar and name, in the account chip's box. */
export const UserChipBones = () => (
	<>
		<Bone className="size-7 shrink-0 rounded-(--publy-radius-circular)" />
		<div className="app-shell-user-name">
			<Bone className="h-3 w-24 rounded-md" />
		</div>
	</>
);
