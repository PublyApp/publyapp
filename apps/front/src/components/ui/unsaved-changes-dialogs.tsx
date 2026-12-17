import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';

/** The two « leave without saving? » confirmations of a dirty drawer: closing
 * it, and navigating away. Fed by `useUnsavedChangesGuard`. */
export const UnsavedChangesDialogs = ({
	isDiscardOpen,
	onDiscardOpenChange,
	onDiscard,
	isNavigationBlocked,
	onLeavePage,
	onStayOnPage,
}: {
	isDiscardOpen: boolean;
	onDiscardOpenChange: (isOpen: boolean) => void;
	onDiscard: () => void;
	isNavigationBlocked: boolean;
	onLeavePage: () => void;
	onStayOnPage: () => void;
}) => {
	const { t } = useTranslation('common');
	const copy = {
		title: t('unsaved-changes-dialog-title'),
		description: t('unsaved-changes-dialog-description'),
		// « Cancel » would read as « close the drawer »: this one means stay.
		cancelLabel: t('stay'),
		tone: 'danger',
	} as const;

	return (
		<>
			<ConfirmDialog
				{...copy}
				confirmLabel={t('leave')}
				isOpen={isDiscardOpen}
				onOpenChange={onDiscardOpenChange}
				onConfirm={onDiscard}
			/>
			<ConfirmDialog
				{...copy}
				confirmLabel={t('leave-page')}
				isOpen={isNavigationBlocked}
				onOpenChange={(isOpen) => {
					if (!isOpen) {
						onStayOnPage();
					}
				}}
				onConfirm={onLeavePage}
			/>
		</>
	);
};
