/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { QueryDisplayQuery } from '~/components/query-display';
import { toSocialAccountRows } from '~/lib/query/social-accounts';

import { IntegrationsReconnectBanner } from './_integrations-reconnect-banner';

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) => key,
		i18n: { resolvedLanguage: 'en', language: 'en' },
	}),
}));

afterEach(cleanup);

const READY: QueryDisplayQuery = {
	isPending: false,
	isLoading: false,
	isFetching: false,
	isError: false,
	error: null,
	data: {},
	refetch: () => new Promise<never>(() => undefined),
};

const BROKEN = {
	id: 'zr-1',
	displayHandle: 'Acme page',
	provider: 'facebook',
	lastError: null,
};

const renderBanner = (rows: ReturnType<typeof toSocialAccountRows>) =>
	render(
		<IntegrationsReconnectBanner
			query={READY}
			accounts={[BROKEN]}
			rows={rows}
			hasManagePermission
			onReconnect={() => {}}
		/>,
	);

describe('IntegrationsReconnectBanner', () => {
	test('ItShouldNeverTakeAnImportedPageMissingFromTheRowsForANativeAccount', () => {
		// While the list loads, or past its first page, the row is not there yet.
		renderBanner([]);

		expect(screen.queryByTestId('reconnect-banner')).toBeNull();
	});

	test('ItShouldShowANativeAccountThatTheRowsResolve', () => {
		renderBanner(
			toSocialAccountRows({
				data: [
					{
						id: 'zr-1',
						provider: 'bluesky',
						displayHandle: 'Acme',
						status: 'needs_reconnect',
						deliveryRoute: 'native',
					},
				],
			}),
		);

		expect(screen.getByTestId('reconnect-banner')).toBeTruthy();
	});
});
