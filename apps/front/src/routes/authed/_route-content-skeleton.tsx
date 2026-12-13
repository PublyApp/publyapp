import { Bone } from '@radandevist/radan-ui/bone';

export const AuthedRouteContentSkeleton = () => (
	<div
		aria-hidden="true"
		className="flex w-full flex-col gap-6"
		data-testid="authed-route-content-skeleton"
	>
		<div className="flex flex-col gap-2">
			<Bone className="rounded-large h-7 w-48" />
			<Bone className="rounded-large h-4 w-72 max-w-full" />
		</div>
		<Bone className="rounded-large h-12 w-full" />
		<Bone className="rounded-large h-64 w-full" />
	</div>
);
