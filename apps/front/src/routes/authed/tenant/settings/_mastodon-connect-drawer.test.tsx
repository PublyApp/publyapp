/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';

let startImpl: (input: {
	tenantId: string;
	instance: string;
}) => Promise<string> = async () => '';

vi.mock('~/lib/query/mastodon-connect', () => ({
	useStartMastodonConnectMutation: () => ({
		mutateAsync: startImpl,
		isPending: false,
	}),
}));

const EN_LABELS = {
	'settings:mastodon-connect-title': 'Connect Mastodon',
	'settings:mastodon-reconnect-title': 'Reconnect Mastodon',
	'settings:mastodon-instance-label': 'Mastodon server',
	'settings:mastodon-instance-help': 'Enter your server address',
	'settings:mastodon-submit': 'Continue to Mastodon',
	'settings:pixelfed-connect-title': 'Connect Pixelfed',
	'settings:pixelfed-instance-label': 'Pixelfed server',
	'settings:pixelfed-instance-help': 'Enter your Pixelfed address',
	'settings:pixelfed-submit': 'Continue to Pixelfed',
	'common:an-error-occurred': 'Something went wrong',
} as const satisfies Record<string, string>;

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) => EN_LABELS[key as keyof typeof EN_LABELS] ?? key,
		i18n: { resolvedLanguage: 'en', language: 'en' },
	}),
}));

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import resourceFR from '~/i18n/locales/fr';
import {
	useFrenchBrowserI18n,
	useNoBrowserI18n,
} from '~/test-helpers/use-french-browser-i18n';

import { MastodonConnectDrawer } from './_mastodon-connect-drawer';

const assign = vi.fn<(url: string) => void>();

vi.mock('@tanstack/react-router', () => ({
	useBlocker: () => ({ status: 'idle' }),
}));

afterEach(() => {
	cleanup();
	useNoBrowserI18n();
	vi.unstubAllGlobals();
	assign.mockReset();
	startImpl = async () => '';
});

const stubLocation = () =>
	vi.stubGlobal('location', { assign, href: '', origin: 'http://localhost' });

describe('mastodon connect drawer', () => {
	test('typed text is asked about before the drawer closes; untouched closes at once', async () => {
		const user = userEvent.setup();
		const onOpenChange = vi.fn<(open: boolean) => void>();
		render(
			<MastodonConnectDrawer open onOpenChange={onOpenChange} tenantId="t1" />,
		);

		await user.type(screen.getByTestId('mastodon-instance'), 'x');
		await user.keyboard('{Escape}');

		await waitFor(() => expect(screen.getByRole('alertdialog')).toBeTruthy());
		expect(onOpenChange).not.toHaveBeenCalled();
	});

	test('an untouched drawer closes without asking', async () => {
		const user = userEvent.setup();
		const onOpenChange = vi.fn<(open: boolean) => void>();
		render(
			<MastodonConnectDrawer open onOpenChange={onOpenChange} tenantId="t1" />,
		);

		await user.keyboard('{Escape}');

		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
		expect(screen.queryByRole('alertdialog')).toBeNull();
	});

	test('ItShouldSendTheBrowserToTheInstanceAuthorizeUrl', async () => {
		stubLocation();
		startImpl = vi
			.fn<typeof startImpl>()
			.mockResolvedValue('https://social.example/oauth/authorize?state=s1');

		render(
			<MastodonConnectDrawer
				open
				onOpenChange={vi.fn<(open: boolean) => void>()}
				tenantId="t1"
			/>,
		);
		await userEvent
			.setup()
			.type(screen.getByTestId('mastodon-instance'), 'social.example');
		await userEvent
			.setup()
			.click(screen.getByRole('button', { name: /continue to mastodon/i }));

		await waitFor(() =>
			expect(assign).toHaveBeenCalledWith(
				'https://social.example/oauth/authorize?state=s1',
			),
		);
		expect(startImpl).toHaveBeenCalledWith({
			tenantId: 't1',
			instance: 'social.example',
			provider: 'mastodon',
		});
	});

	test('ItShouldStartAPixelfedFlowWithItsOwnCopyAndProvider', async () => {
		stubLocation();
		startImpl = vi
			.fn<typeof startImpl>()
			.mockResolvedValue('https://pix.example/oauth/authorize?state=s2');

		render(
			<MastodonConnectDrawer
				open
				onOpenChange={vi.fn<(open: boolean) => void>()}
				tenantId="t1"
				provider="pixelfed"
			/>,
		);
		expect(screen.getByTestId('pixelfed-connect-drawer')).toBeTruthy();
		await userEvent
			.setup()
			.type(screen.getByTestId('mastodon-instance'), 'pix.example');
		await userEvent
			.setup()
			.click(screen.getByRole('button', { name: /continue to pixelfed/i }));

		await waitFor(() =>
			expect(assign).toHaveBeenCalledWith(
				'https://pix.example/oauth/authorize?state=s2',
			),
		);
		expect(startImpl).toHaveBeenCalledWith({
			tenantId: 't1',
			instance: 'pix.example',
			provider: 'pixelfed',
		});
	});

	test('ItShouldShowTheServersReasonOnTheInstanceFieldWhenTheHostIsRefused', async () => {
		stubLocation();
		startImpl = vi.fn<typeof startImpl>().mockRejectedValue({
			status: 422,
			translationKey: 'mastodon-instance-invalid',
			errors: {
				instance: ['Enter the public https address of a Mastodon server.'],
			},
		});

		render(
			<MastodonConnectDrawer
				open
				onOpenChange={vi.fn<(open: boolean) => void>()}
				tenantId="t1"
			/>,
		);
		await userEvent
			.setup()
			.type(screen.getByTestId('mastodon-instance'), 'localhost');
		await userEvent
			.setup()
			.click(screen.getByRole('button', { name: /continue to mastodon/i }));

		await waitFor(() =>
			expect(screen.getByText(/public https address/i)).toBeTruthy(),
		);
		expect(assign).not.toHaveBeenCalled();
	});

	test('ItShouldShowInFrenchTheServersReasonOnTheInstanceFieldWhenTheHostIsRefused', async () => {
		useFrenchBrowserI18n();
		stubLocation();
		startImpl = vi.fn<typeof startImpl>().mockRejectedValue({
			status: 422,
			translationKey: 'mastodon-instance-invalid',
			errors: {
				instance: ['Enter the public https address of a Mastodon server.'],
			},
		});

		render(
			<MastodonConnectDrawer
				open
				onOpenChange={vi.fn<(open: boolean) => void>()}
				tenantId="t1"
			/>,
		);
		await userEvent
			.setup()
			.type(screen.getByTestId('mastodon-instance'), 'localhost');
		await userEvent
			.setup()
			.click(screen.getByRole('button', { name: /continue to mastodon/i }));

		await waitFor(() =>
			expect(
				screen.getByText(
					resourceFR['response-message']['mastodon-instance-invalid'],
				),
			).toBeTruthy(),
		);
		expect(assign).not.toHaveBeenCalled();
	});

	test('ItShouldAskTheFlowToComeBackAsTheSameAccountOnReconnect', async () => {
		stubLocation();
		startImpl = vi
			.fn<typeof startImpl>()
			.mockResolvedValue('https://social.example/oauth/authorize?state=s3');

		render(
			<MastodonConnectDrawer
				open
				onOpenChange={vi.fn<(open: boolean) => void>()}
				tenantId="t1"
				account={{
					id: 'a1',
					provider: 'mastodon',
					displayHandle: 'me@social.example',
					statusWire: 'needs_reconnect',
					tone: 'warning',
					statusLabelKey: 'settings:status-needs-reconnect',
					lastSuccessAt: null,
					projectIds: [],
					defaultVisibility: 'public',
					deliveryRoute: 'native',
					aggregatorKind: null,
					aggregatorAccountId: null,
					failureReason: null,
					lastError: null,
				}}
			/>,
		);
		await userEvent
			.setup()
			.click(screen.getByRole('button', { name: /continue to mastodon/i }));

		await waitFor(() =>
			expect(startImpl).toHaveBeenCalledWith({
				tenantId: 't1',
				instance: 'social.example',
				provider: 'mastodon',
				socialAccountId: 'a1',
			}),
		);
	});

	test('ItShouldPrefillAndLockTheInstanceOnReconnect', () => {
		render(
			<MastodonConnectDrawer
				open
				onOpenChange={vi.fn<(open: boolean) => void>()}
				tenantId="t1"
				account={{
					id: 'a1',
					provider: 'mastodon',
					displayHandle: 'me@social.example',
					statusWire: 'needs_reconnect',
					tone: 'warning',
					statusLabelKey: 'settings:status-needs-reconnect',
					lastSuccessAt: null,
					projectIds: [],
					defaultVisibility: 'public',
					deliveryRoute: 'native',
					aggregatorKind: null,
					aggregatorAccountId: null,
					failureReason: null,
					lastError: null,
				}}
			/>,
		);

		const input = screen.getByTestId('mastodon-instance');
		expect((input as HTMLInputElement).value).toBe('social.example');
		expect((input as HTMLInputElement).disabled).toBe(true);
	});
});
