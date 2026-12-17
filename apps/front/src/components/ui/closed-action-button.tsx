import { type ComponentProps, useId } from 'react';
import { Button } from '~/components/ui/button';
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from '~/components/ui/tooltip';
import { cn } from '~/lib/utils';

/** A button that stays visible but closed, and says why: `aria-disabled` keeps it
 * focusable, the reason is read by screen readers and shown in a tooltip (none
 * opens on a touch screen: also write it next to the button where that matters). */
export const ClosedActionButton = ({
	reason,
	className,
	children,
	...props
}: Omit<ComponentProps<typeof Button>, 'aria-disabled' | 'aria-describedby'> & {
	reason: string;
}) => {
	const hintId = useId();

	return (
		<Tooltip>
			<TooltipTrigger
				render={
					<Button
						type="button"
						{...props}
						aria-disabled
						aria-describedby={hintId}
						className={cn(
							className,
							'aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
						)}
					/>
				}
			>
				{children}
				<span id={hintId} className="sr-only">
					{reason}
				</span>
			</TooltipTrigger>
			<TooltipContent>{reason}</TooltipContent>
		</Tooltip>
	);
};
