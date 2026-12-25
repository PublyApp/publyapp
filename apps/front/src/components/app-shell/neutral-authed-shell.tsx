import { Bone } from '@radandevist/radan-ui/bone';
import type { ReactNode } from 'react';
import {
	getRailItemsForPath,
	getSecondaryPanelItems,
} from '~/lib/navigation/route-metadata';
import { SHELL_SCROLL_ID } from '~/lib/navigation/shell-scroll';

import { PanelLinkBone, RailLinkBone, UserChipBones } from './_nav-bones';

type NeutralAuthedShellProps = {
	children: ReactNode;
	isRecovery?: boolean;
	pathname: string;
};

const RailBones = ({ pathname }: { pathname: string }) => (
	<>
		<Bone className="rounded-large mb-1 size-8" />
		<div className="app-shell-rail-links">
			{getRailItemsForPath(pathname).map((item) => (
				<RailLinkBone key={item.id} />
			))}
		</div>
		<div className="app-shell-rail-spacer" />
	</>
);

const PanelBones = ({ pathname }: { pathname: string }) => (
	<>
		<div className="app-shell-secondary-header">
			<div className="app-shell-secondary-title">
				<Bone className="h-3 w-24 rounded-md" />
			</div>
		</div>
		<div className="app-shell-secondary-nav">
			{getSecondaryPanelItems(pathname).map((item) => (
				<PanelLinkBone key={item.id} />
			))}
		</div>
	</>
);

const TopbarBones = ({ hasSecondaryPanel }: { hasSecondaryPanel: boolean }) => (
	<>
		<div className="app-shell-topbar-left">
			<div className="flex size-8 items-center justify-center md:hidden">
				<Bone className="size-[18px] rounded-md" />
			</div>
			{hasSecondaryPanel ? (
				<>
					<div className="hidden size-8 items-center justify-center lg:flex">
						<Bone className="size-[18px] rounded-md" />
					</div>
					<div className="app-shell-topbar-separator hidden lg:block" />
				</>
			) : null}
			<Bone className="h-3 w-24 rounded-md" />
		</div>
		<div className="app-shell-topbar-right">
			{/* `block`: like the real button's own display, it wins over the
			    phone rule of this class, so the slot is there on a phone too. */}
			<Bone className="app-shell-topbar-action-btn block" />
			<div className="app-shell-topbar-separator" />
			<div className="app-shell-user-chip">
				<UserChipBones />
				<Bone className="size-4 rounded-sm" />
			</div>
		</div>
	</>
);

/**
 * The frame of an authenticated route while the browser validates the
 * session: the real shell's regions, sizes and entry counts, all derived from
 * the public pathname. It deliberately contains no links, labels, branding,
 * identity, or authenticated mode marker. When the validation fails
 * (`isRecovery`) the regions stay in place, empty: nothing is loading there.
 */
export const NeutralAuthedShell = ({
	children,
	isRecovery = false,
	pathname,
}: NeutralAuthedShellProps) => {
	const hasSecondaryPanel = getSecondaryPanelItems(pathname).length >= 2;

	return (
		<div
			aria-hidden={isRecovery ? undefined : 'true'}
			className="app-shell-workspace neutral-authed-shell"
			data-testid={
				isRecovery ? 'neutral-authed-recovery' : 'neutral-authed-shell'
			}
			data-has-secondary-panel={hasSecondaryPanel ? 'true' : undefined}
			data-panel-open={hasSecondaryPanel ? 'true' : 'false'}
			inert={isRecovery ? undefined : true}
		>
			<div className="app-shell-rail" data-testid="neutral-authed-shell-rail">
				{isRecovery ? null : <RailBones pathname={pathname} />}
			</div>

			{hasSecondaryPanel ? (
				<div className="app-shell-secondary-panel">
					<div className="app-shell-secondary-panel-inner">
						{isRecovery ? null : <PanelBones pathname={pathname} />}
					</div>
				</div>
			) : null}

			<div className="app-shell-body">
				<div
					className="app-shell-topbar"
					data-testid="neutral-authed-shell-topbar"
				>
					{isRecovery ? null : (
						<TopbarBones hasSecondaryPanel={hasSecondaryPanel} />
					)}
				</div>
				<main
					className="app-shell-main"
					data-scroll-restoration-id={SHELL_SCROLL_ID}
				>
					{children}
				</main>
			</div>
		</div>
	);
};
