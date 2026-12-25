import { useState, type RefObject } from 'react';
import { UnsavedChangesDialogs } from '~/components/ui/unsaved-changes-dialogs';
import { useDrawerHistory } from '~/lib/url-state/use-drawer-history';

import { InviteTenantUserDrawer } from './_invite-user-drawer';

export const InviteTenantUserDrawerHost = ({
	tenantId,
	isOpen,
	onOpenChange,
	onInvited,
	onSessionExpired,
	finalFocusRef,
}: {
	tenantId: string;
	isOpen: boolean;
	onOpenChange: (isOpen: boolean) => void;
	onInvited?: () => void;
	onSessionExpired: () => void;
	finalFocusRef?: RefObject<HTMLButtonElement | null>;
}) => {
	const [isInviteFormDirty, setIsInviteFormDirty] = useState(false);
	const drawer = useDrawerHistory({
		isOpen,
		isDirty: isInviteFormDirty,
		onOpenChange,
	});

	const handleInvited = () => {
		drawer.setOpen(false);
		onInvited?.();
	};

	return (
		<>
			<InviteTenantUserDrawer
				tenantId={tenantId}
				isOpen={isOpen}
				onOpenChange={drawer.setOpen}
				onRequestClose={drawer.requestClose}
				onInvited={handleInvited}
				onSessionExpired={onSessionExpired}
				onDirtyChange={setIsInviteFormDirty}
				finalFocusRef={finalFocusRef}
			/>
			<UnsavedChangesDialogs {...drawer.dialogs} />
		</>
	);
};
