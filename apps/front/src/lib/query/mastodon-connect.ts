import { createUntypedString } from '@microsoft/kiota-abstractions';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'react-query-kit';
import { invalidateSocialAccounts } from '~/lib/query/social-accounts';

import { tenant } from './kit';

/** The fediverse networks that share this OAuth flow (Pixelfed, #2175). */
export type FediverseProvider = 'mastodon' | 'pixelfed';

type StartMastodonConnectInput = {
	tenantId: string;
	instance: string;
	provider: FediverseProvider;
	/** Set by a reconnect: the flow must come back as this account (#2186). */
	socialAccountId?: string;
};

type CompleteMastodonConnectInput = {
	tenantId: string;
	code: string;
	state: string;
};

/**
 * The `tenant-mastodon-connect` family (#2766): the two legs of the Mastodon /
 * Pixelfed OAuth flow, through the client of the tenant the variables name.
 */
export const mastodonConnectApi = router(
	['tenant', 'tenant-mastodon-connect'],
	{
		/** First leg: the API registers PublyApp on the instance (once per host)
		 * and returns the instance's authorize URL. */
		start: tenant.mutation<string, StartMastodonConnectInput>({
			run: async (client, { instance, provider, socialAccountId }) => {
				const result = await client.socialAccounts.mastodon.start.post({
					instance: createUntypedString(instance),
					provider: createUntypedString(provider),
					socialAccountId:
						socialAccountId === undefined
							? undefined
							: createUntypedString(socialAccountId),
				});
				if (!result?.authorizeUrl) {
					throw new Error('mastodon authorize url was empty');
				}

				return result.authorizeUrl;
			},
			meta: { silentSuccess: true, validationHandledByForm: true },
		}),
		/** Last leg: the instance sent the browser back with `code` and `state`. */
		complete: tenant.mutation<void, CompleteMastodonConnectInput>({
			run: async (client, { code, state }) => {
				await client.socialAccounts.mastodon.callback.post({
					code: createUntypedString(code),
					state: createUntypedString(state),
				});
			},
			meta: {
				successMessage: 'social-account-fediverse-connected',
				// The reconnect-mismatch dialog is the feedback for this one failure.
				silentFailureKeys: ['mastodon-reconnect-account-mismatch'],
			},
		}),
	},
);

export const useStartMastodonConnectMutation = () =>
	// react-doctor-disable-next-line react-doctor/query-mutation-missing-invalidation -- start only mints a pending authorization on the server and returns a URL; no cached query changes until the callback completes (which invalidates the list).
	mastodonConnectApi.start.useMutation();

export const useCompleteMastodonConnectMutation = () => {
	const queryClient = useQueryClient();

	return mastodonConnectApi.complete.useMutation({
		onSuccess: () => invalidateSocialAccounts(queryClient),
	});
};
