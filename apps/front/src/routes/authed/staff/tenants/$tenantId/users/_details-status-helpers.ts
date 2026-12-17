import {
	getMembershipActionLabel,
	getNormalizedTenantUserStatus,
} from '~/components/members/member-status-rule';

const TENANT_USER_STATUS_ACTIVE = 'active';
const TENANT_USER_STATUS_GLOBALLY_SUSPENDED = 'globally_suspended';
const TENANT_USER_STATUS_SUSPENDED = 'suspended';

export type TenantUserDetailsActionState = {
	canChangeStatus: boolean;
	isGloballySuspended: boolean;
	isStatusActionPending: boolean;
	isRemoveActionPending: boolean;
	isAnyActionPending: boolean;
	membershipAction: 'suspend' | 'reactivate' | null;
	membershipActionDisabled: boolean;
};

export const getDetailsActionState = ({
	status,
	suspendIsPending,
	reactivateIsPending,
	removeIsPending,
}: {
	status: string | null | undefined;
	suspendIsPending: boolean;
	reactivateIsPending: boolean;
	removeIsPending: boolean;
}): TenantUserDetailsActionState => {
	const normalizedStatus = getNormalizedTenantUserStatus(status);
	const canSuspend = normalizedStatus === TENANT_USER_STATUS_ACTIVE;
	const canReactivate = normalizedStatus === TENANT_USER_STATUS_SUSPENDED;
	const isStatusActionPending = suspendIsPending || reactivateIsPending;
	const isGloballySuspended =
		normalizedStatus === TENANT_USER_STATUS_GLOBALLY_SUSPENDED;
	const membershipAction = getMembershipActionLabel(normalizedStatus);

	return {
		canChangeStatus: canSuspend || canReactivate,
		isGloballySuspended,
		isStatusActionPending,
		isRemoveActionPending: removeIsPending,
		isAnyActionPending: isStatusActionPending || removeIsPending,
		membershipAction,
		membershipActionDisabled:
			isStatusActionPending || isGloballySuspended || !membershipAction,
	};
};
