import { IconInfoCircle } from '@tabler/icons-react';
import { Button } from '~/components/ui/button';

import { DialogShell, footerButtonClass } from './confirm-dialog';

/** A window that only tells something: the shell of a confirmation, a title and
 * one button that closes it. */
export const NoticeDialog = ({
	isOpen,
	title,
	closeLabel,
	finalFocus,
	onClose,
}: {
	isOpen: boolean;
	title: string;
	closeLabel: string;
	finalFocus?: () => HTMLElement | null;
	onClose: () => void;
}) => (
	<DialogShell
		isOpen={isOpen}
		tone="primary"
		icon={IconInfoCircle}
		title={title}
		finalFocus={finalFocus}
		onOpenChange={(next) => {
			if (!next) {
				onClose();
			}
		}}
		footer={
			<Button type="button" className={footerButtonClass} onClick={onClose}>
				{closeLabel}
			</Button>
		}
	/>
);
