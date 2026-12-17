import { type ComponentProps, useId } from 'react';
import { Button } from '~/components/ui/button';
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from '~/components/ui/tooltip';
import { cn } from '~/lib/utils';

/** A closed button that stays focusable and says why (screen readers, tooltip); touch has no tooltip. */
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
