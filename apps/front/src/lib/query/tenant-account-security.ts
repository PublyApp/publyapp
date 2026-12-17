import { createUntypedString } from '@microsoft/kiota-abstractions';
import { RetryHandlerOptions } from '@microsoft/kiota-http-fetchlibrary';
import { router } from 'react-query-kit';

import type {
	ApiResponse,
	ChangeOwnPasswordBody,
} from '@org/client-ts/models/index';

import { required, tenant } from './kit';

export type ChangePasswordInput = {
	tenantId: string;
	currentPassword: string;
	newPassword: string;
};

export const buildChangePasswordBody = ({
	currentPassword,
	newPassword,
}: ChangePasswordInput): ChangeOwnPasswordBody => ({
	currentPassword: createUntypedString(currentPassword),
	newPassword: createUntypedString(newPassword),
});

/** The `tenant-account-security` family: the signed-in user's own credentials. */
export const tenantAccountSecurityApi = router(
	['tenant', 'tenant-account-security'],
	{
		changePassword: tenant.mutation<ApiResponse, ChangePasswordInput>({
			// The mutation cache keeps `variables` until it is collected: collect
			// at once so a password never outlives the call that sent it.
			gcTime: 0,
			// The page owns every message (field errors, toasts): no second toast.
			meta: { silentSuccess: true, skipGlobalErrorHandler: true },
			run: async (client, input) =>
				required(
					await client.account.password.post(buildChangePasswordBody(input), {
						// Kiota would re-send a 429 up to 3 times, waiting out Retry-After
						// (up to 180 s each): the button would spin for minutes and the
						// password would be sent again. Show the refusal at once instead.
						options: [new RetryHandlerOptions({ maxRetries: 0 })],
					}),
					'password change',
				),
		}),
	},
);
