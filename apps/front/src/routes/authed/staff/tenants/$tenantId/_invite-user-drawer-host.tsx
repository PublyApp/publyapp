import { useState, type RefObject } from 'react';
import { UnsavedChangesDialogs } from '~/components/ui/unsaved-changes-dialogs';
import { useUnsavedChangesGuard } from '~/lib/forms/use-unsaved-changes-guard';

import { InviteTenantUserDrawer } from './_invite-user-drawer';
import { KnownRolesProvider } from './_known-roles-provider';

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
	const guard = useUnsavedChangesGuard({
		isOpen,
		isDirty: isInviteFormDirty,
		onOpenChange,
	});

	const handleInvited = () => {
		guard.setOpen(false);
		onInvited?.();
	};

	return (
		<>
			<KnownRolesProvider>
				<InviteTenantUserDrawer
					tenantId={tenantId}
					isOpen={isOpen}
					onOpenChange={guard.setOpen}
					onInvited={handleInvited}
					onSessionExpired={onSessionExpired}
					onDirtyChange={setIsInviteFormDirty}
					finalFocusRef={finalFocusRef}
				/>
			</KnownRolesProvider>
			<UnsavedChangesDialogs {...guard.dialogs} />
		</>
	);
};
