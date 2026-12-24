import { Card } from '@radandevist/radan-ui/card';
import type { ReactNode } from 'react';
import { cn } from '~/lib/utils';

/**
 * The one section card: the radan-ui `Card` (frame, label row, inner block)
 * with an optional icon and action in the label row. StatCards stay for
 * figures; everything else — detail sections, charts, form previews, danger
 * zones — is a section card. The body has no padding: callers bring their own.
 */
export const SectionCard = ({
	label,
	icon,
	action,
	children,
	className,
	headerClassName,
	contentClassName,
}: {
	label: ReactNode;
	icon?: ReactNode;
	action?: ReactNode;
	children: ReactNode;
	className?: string;
	/** Extra classes for the label row (e.g. a min-height kept after its
	 * action cluster steps aside). */
	headerClassName?: string;
	contentClassName?: string;
}) => (
	<Card className={className}>
		<Card.Header className={headerClassName}>
			<Card.Header.Heading>
				{icon ? <Card.Header.Icon>{icon}</Card.Header.Icon> : null}
				<Card.Header.Label>{label}</Card.Header.Label>
			</Card.Header.Heading>
			{action}
		</Card.Header>
		<Card.Body
			className={cn(
				'flex min-w-0 flex-1 flex-col overflow-hidden p-0',
				contentClassName,
			)}
		>
			{children}
		</Card.Body>
	</Card>
);
