import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';

/** What `useLeaveGuard` returns, as far as the dialog needs it. */
type LeaveBlocker = {
	status: string;
	proceed?: () => void;
	reset?: () => void;
};

/** The « leave without saving? » question of a page form (Stay keeps the text). */
export const LeaveGuardDialog = ({ blocker }: { blocker: LeaveBlocker }) => {
	const { t } = useTranslation('common');

	return (
		<ConfirmDialog
			isOpen={blocker.status === 'blocked'}
			title={t('unsaved-changes-dialog-title')}
			description={t('unsaved-changes-dialog-description')}
			confirmLabel={t('leave-page')}
			cancelLabel={t('stay')}
			tone="danger"
			onConfirm={() => blocker.proceed?.()}
			onOpenChange={(isOpen) => {
				if (!isOpen) {
					blocker.reset?.();
				}
			}}
		/>
	);
};
