import { AppShell as Frame } from '@radandevist/radan-ui/app-shell';
import { Bone } from '@radandevist/radan-ui/bone';
import { useMatches } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import {
	getRailItemsForPath,
	getSecondaryPanelItems,
	isDetailPage,
} from '~/lib/navigation/route-metadata';
import { SHELL_SCROLL_ID } from '~/lib/navigation/shell-scroll';

import { usePanelState } from '../../lib/navigation/panel-state';
import { UserChipBones } from './_nav-bones';

type NeutralAuthedShellProps = {
	children: ReactNode;
	isRecovery?: boolean;
	pathname: string;
};

const RailBones = ({ pathname }: { pathname: string }) => (
	<>
		<Frame.Rail.Home.Skeleton />
		{getRailItemsForPath(pathname).map((item) => (
			<Frame.Rail.Item.Skeleton key={item.id} />
		))}
	</>
);

const PanelBones = ({ pathname }: { pathname: string }) => (
	<Frame.Panel.Group.Skeleton>
		<Frame.Panel.Title.Skeleton />
		{getSecondaryPanelItems(pathname).map((item) => (
			<Frame.Panel.Item.Skeleton key={item.id} />
		))}
	</Frame.Panel.Group.Skeleton>
);

const TopbarBones = ({
	hasSecondaryPanel,
	isDetail,
}: {
	hasSecondaryPanel: boolean;
	isDetail: boolean;
}) => (
	<Frame.TopBar.Skeleton
		className="justify-between"
		data-testid="neutral-authed-shell-topbar"
	>
		<div className="flex min-w-0 items-center gap-3">
			{hasSecondaryPanel ? (
				<>
					<Frame.PanelToggle.Skeleton />
					<div className="app-shell-topbar-separator max-md:hidden" />
				</>
			) : null}
			<Bone className="h-3 w-24 rounded-md" />
		</div>
		<div className="flex shrink-0 items-center gap-2">
			{/* The real bar's second menu button, on a detail page below md. */}
			{isDetail ? <Bone className="size-11 md:hidden" /> : null}
			{/* `block`: like the real button's own display, it wins over the
			    phone rule of this class, so the slot is there on a phone too. */}
			<Bone className="app-shell-topbar-action-btn block" />
			<div className="app-shell-topbar-separator" />
			<div className="app-shell-user-chip">
				<UserChipBones />
				<Bone className="size-4 rounded-sm" />
			</div>
		</div>
	</Frame.TopBar.Skeleton>
);

/**
 * The frame of an authenticated route while the browser validates the
 * session: the real shell's regions, sizes and entry counts, all derived from
 * the public pathname. It deliberately contains no links, labels, branding,
 * identity, or authenticated mode marker. When the validation fails
 * (`isRecovery`) the regions stay in place, empty: nothing is loading there,
 * and the phone's bar keeps the height of its menu button.
 */
export const NeutralAuthedShell = ({
	children,
	isRecovery = false,
	pathname,
}: NeutralAuthedShellProps) => {
	const hasSecondaryPanel = getSecondaryPanelItems(pathname).length >= 2;
	const { open: panelOpen } = usePanelState();
	const params = useMatches({
		select: (matches) => matches.at(-1)?.params ?? {},
	});

	return (
		<Frame
			panelOpen={hasSecondaryPanel && panelOpen}
			aria-hidden={isRecovery ? undefined : 'true'}
			data-testid={
				isRecovery ? 'neutral-authed-recovery' : 'neutral-authed-shell'
			}
			inert={isRecovery ? undefined : true}
		>
			<Frame.Rail.Skeleton data-testid="neutral-authed-shell-rail">
				{isRecovery ? null : <RailBones pathname={pathname} />}
			</Frame.Rail.Skeleton>
			{hasSecondaryPanel ? (
				<Frame.Panel.Skeleton>
					{isRecovery ? null : <PanelBones pathname={pathname} />}
				</Frame.Panel.Skeleton>
			) : null}
			<Frame.Body>
				{isRecovery ? (
					<Frame.TopBar data-testid="neutral-authed-shell-topbar">
						<div className="size-11 shrink-0 md:hidden" />
					</Frame.TopBar>
				) : (
					<TopbarBones
						hasSecondaryPanel={hasSecondaryPanel}
						isDetail={isDetailPage(pathname, params)}
					/>
				)}
				<Frame.Main
					className="app-shell-main"
					data-scroll-restoration-id={SHELL_SCROLL_ID}
				>
					{children}
				</Frame.Main>
			</Frame.Body>
		</Frame>
	);
};
