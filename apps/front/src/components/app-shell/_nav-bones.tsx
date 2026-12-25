import { Bone } from '@radandevist/radan-ui/bone';

/** One rail entry whose identity is not known yet, in the real entry's box. */
export const RailLinkBone = () => (
	<div className="app-shell-rail-link">
		<Bone className="size-[17px] rounded-md" />
	</div>
);

/** One labelled entry (side panel, phone menu) in the real entry's box. */
export const PanelLinkBone = () => (
	<div className="app-shell-secondary-nav-link">
		<Bone className="size-4 shrink-0 rounded-sm" />
		<Bone className="h-3 w-28 rounded-md" />
	</div>
);

/** The signed-in user's avatar and name, in the account chip's box. */
export const UserChipBones = () => (
	<>
		<Bone className="size-7 shrink-0 rounded-(--publy-radius-circular)" />
		<div className="app-shell-user-name">
			<Bone className="h-3 w-24 rounded-md" />
		</div>
	</>
);
