import {
	EmptyState,
	ErrorState,
	type StateIcon,
} from '@radandevist/radan-ui/app-state';
import { IconAlertCircle, IconInbox, IconSearchOff } from '@tabler/icons-react';
import type { ReactNode, Ref } from 'react';
import type { ErrorTone } from '~/components/ui/error-tone';

/** Adapter over the radan-ui `EmptyState` / `ErrorState` blocks: no local look. */
type StateSurfaceProps = {
	icon?: StateIcon;
	ariaLive?: 'polite' | 'assertive' | 'off';
	title: string;
	description?: ReactNode;
	actions?: ReactNode;
	testId?: string;
	className?: string;
};

type ErrorStateSurfaceProps = StateSurfaceProps & {
	tone?: ErrorTone;
	role?: 'alert' | 'status';
	/** Extra content between the description and the actions (a hint line). */
	afterDescription?: ReactNode;
	/** `inline` sits in a card or a list; `page` is the h1 of a whole screen
	 * (its caller owns the vertical room and may focus the title). */
	scale?: 'inline' | 'page';
	titleRef?: Ref<HTMLHeadingElement>;
};

export const StateSurface = ({
	icon = IconInbox,
	ariaLive,
	title,
	description,
	actions,
	testId,
	className,
}: StateSurfaceProps) => (
	<EmptyState
		role="status"
		aria-live={ariaLive}
		data-testid={testId}
		className={className}
	>
		<EmptyState.Pictogram icon={icon} />
		<EmptyState.Title render={<div />}>{title}</EmptyState.Title>
		{description ? <EmptyState.Text>{description}</EmptyState.Text> : null}
		{actions ? <EmptyState.Actions>{actions}</EmptyState.Actions> : null}
	</EmptyState>
);

const liveRegionOf = { alert: 'assertive', status: 'polite' } as const;

/** The tinted status block: errors, and `role="status"` success states. */
export const ErrorStateSurface = ({
	icon = IconAlertCircle,
	tone = 'danger',
	role = 'alert',
	ariaLive = liveRegionOf[role],
	scale = 'inline',
	title,
	titleRef,
	description,
	afterDescription,
	actions,
	testId,
}: ErrorStateSurfaceProps) => (
	<ErrorState
		role={role}
		aria-live={ariaLive}
		data-testid={testId}
		// shrink-0 (#2315); `*:py-12` pads the test-id block itself.
		className={
			scale === 'page' ? 'min-h-0 p-0' : 'min-h-60 shrink-0 px-6 *:py-12'
		}
	>
		<ErrorState.Pictogram icon={icon} tone={tone} />
		{scale === 'page' ? (
			<ErrorState.Title
				ref={titleRef}
				tabIndex={-1}
				className="focus:outline-none"
			>
				{title}
			</ErrorState.Title>
		) : (
			<ErrorState.Title render={<div />}>{title}</ErrorState.Title>
		)}
		{description ? (
			<ErrorState.Description>{description}</ErrorState.Description>
		) : null}
		{afterDescription}
		{actions ? <ErrorState.Actions>{actions}</ErrorState.Actions> : null}
	</ErrorState>
);

export const NoMatchStateSurface = ({
	icon = IconSearchOff,
	...props
}: StateSurfaceProps) => <StateSurface {...props} icon={icon} />;
