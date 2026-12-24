/**
 * @vitest-environment jsdom
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { StubApiClient } from '~/test-helpers/stub-api-client';

const mocks = vi.hoisted(() => ({
	getOrCreateClient: vi.fn<(tenantId: string) => StubApiClient>(),
	needsReconnect: vi.fn<() => Promise<object>>(),
	post: vi.fn<() => Promise<void>>(),
}));

vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({ getOrCreateClient: mocks.getOrCreateClient }),
	resolveApiBaseUrl: () => 'https://api.example.test',
}));

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { useCompleteMastodonConnectMutation } from './mastodon-connect';
// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { useNeedsReconnectAccountsQuery } from './needs-reconnect-accounts';
// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import {
	useConnectDiscordWebhookMutation,
	useConnectSocialAccountMutation,
	useDisconnectSocialAccountMutation,
	useReconnectSocialAccountMutation,
} from './social-accounts';

const tenantId = '11111111-1111-1111-1111-111111111111';
const socialAccountId = '22222222-2222-2222-2222-222222222222';
const brokenAnswer = {
	accounts: [{ id: socialAccountId, displayHandle: '@a', provider: 'bluesky' }],
};

let queryClient = new QueryClient();
const wrapper = ({ children }: { children: ReactNode }) => (
	<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

beforeEach(() => {
	vi.clearAllMocks();
	queryClient = new QueryClient();
	mocks.post.mockResolvedValue();
	mocks.needsReconnect.mockResolvedValue(brokenAnswer);
	mocks.getOrCreateClient.mockReturnValue({
		socialAccounts: {
			needsReconnectAccounts: { get: mocks.needsReconnect },
			connect: { post: mocks.post },
			discordWebhook: { post: mocks.post },
			mastodon: { callback: { post: mocks.post } },
			bySocialAccountId: () => ({
				reconnect: { post: mocks.post },
				disconnect: { post: mocks.post },
			}),
		},
	});
});

// The banner lists accounts that need reconnection; its list never expires by
// itself, so every connect, reconnect and disconnect must refresh it.
const useAll = () => ({
	banner: useNeedsReconnectAccountsQuery(tenantId),
	reconnect: useReconnectSocialAccountMutation(),
	discord: useConnectDiscordWebhookMutation(),
	connect: useConnectSocialAccountMutation(),
	disconnect: useDisconnectSocialAccountMutation(),
	mastodon: useCompleteMastodonConnectMutation(),
});
type All = ReturnType<typeof useAll>;

const cases: Array<[string, (all: All) => Promise<void>]> = [
	[
		'Bluesky reconnect',
		(all) =>
			all.reconnect.mutateAsync({
				tenantId,
				socialAccountId,
				appPassword: 'x',
			}),
	],
	[
		'Discord reconnect',
		(all) =>
			all.discord.mutateAsync({
				tenantId,
				webhookUrl: 'https://d/w',
				socialAccountId,
			}),
	],
	[
		'Bluesky connect',
		(all) =>
			all.connect.mutateAsync({ tenantId, identifier: 'a', appPassword: 'x' }),
	],
	[
		'disconnect',
		(all) => all.disconnect.mutateAsync({ tenantId, socialAccountId }),
	],
	[
		'Mastodon return page',
		(all) => all.mastodon.mutateAsync({ tenantId, code: 'c', state: 's' }),
	],
];

describe.each(cases)('%s', (_name, run) => {
	test('ItShouldRemoveTheAccountFromTheReconnectBannerWithoutAReload', async () => {
		const { result } = renderHook(useAll, { wrapper });
		await waitFor(() =>
			expect(result.current.banner.data?.accounts).toHaveLength(1),
		);
		mocks.needsReconnect.mockResolvedValue({ accounts: [] });

		await run(result.current);

		await waitFor(() =>
			expect(result.current.banner.data?.accounts).toHaveLength(0),
		);
	});
});
