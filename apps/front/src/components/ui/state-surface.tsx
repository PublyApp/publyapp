import {
	EmptyState,
	ErrorState,
	type StateIcon,
} from '@radandevist/radan-ui/app-state';
import { IconAlertCircle, IconInbox, IconSearchOff } from '@tabler/icons-react';
import type { ReactNode, Ref } from 'react';
import type { ErrorTone } from '~/components/ui/error-tone';

/**
 * Adapter over the shared radan-ui `EmptyState` / `ErrorState` blocks: the
 * app keeps its call-site vocabulary (title, description, actions, testId)
 * and the library owns the pictogram, the type scale and the spacing. No
 * local look lives here.
 */
type StateSurfaceProps = {
	icon?: StateIcon;
	ariaLive?: 'polite' | 'assertive' | 'off';
	title: string;
	description?: ReactNode;
	actions?: ReactNode;
	testId?: string;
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
}: StateSurfaceProps) => (
	<EmptyState role="status" aria-live={ariaLive} data-testid={testId}>
		<EmptyState.Pictogram icon={icon} />
		<EmptyState.Title render={<div />}>{title}</EmptyState.Title>
		{description ? <EmptyState.Text>{description}</EmptyState.Text> : null}
		{actions ? <EmptyState.Actions>{actions}</EmptyState.Actions> : null}
	</EmptyState>
);

const rootClassName = {
	inline: 'min-h-60 px-6 py-12',
	page: 'min-h-0 p-0',
} as const;

const liveRegionOf = { alert: 'assertive', status: 'polite' } as const;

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
		className={rootClassName[scale]}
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
