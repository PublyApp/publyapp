/**
 * @vitest-environment jsdom
 */
// Real catalogues, restricted to the namespaces the Integrations route declares (plus its
// tenant parent and the globals), exactly like the root loader: a sentence kept in another
// namespace would reach the screen as its raw key.
import { cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, describe, expect, test, vi } from 'vitest';

vi.unmock('react-i18next');
import resourceEN from '~/i18n/locales/en';
import resourceFR from '~/i18n/locales/fr';
import { createI18nFromResources } from '~/lib/i18n/react-i18n';
import { toSocialAccountRows } from '~/lib/query/social-accounts';

import { collectI18nNamespaces } from '@org/shared-ts/lib/i18n/namespaces';

vi.mock('@tanstack/react-router', () => ({
	createFileRoute: () => (options: Record<string, unknown>) => ({
		...options,
		options,
	}),
	Link: ({ to, children }: { to: string; children?: React.ReactNode }) => (
		<a href={to}>{children}</a>
	),
	useRouterState: () => ({}),
}));

// eslint-disable-next-line import/first
import { Route as TenantRoute } from '~/routes/authed/tenant';
// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { Route as IntegrationsRoute } from '~/routes/authed/tenant/settings/integrations';

// The list of services: answered, or failing to load.
const services = vi.hoisted(() => ({ failing: false }));

vi.mock('~/lib/query/aggregators', async (importOriginal) => ({
	...(await importOriginal<object>()),
	useAggregatorsQuery: () =>
		services.failing
			? {
					data: undefined,
					isPending: false,
					isLoading: false,
					isFetching: false,
					isError: true,
					error: new Error('down'),
					refetch: () => new Promise<never>(() => undefined),
				}
			: {
					data: { aggregators: [{ kind: 'zernio', displayName: 'Zernio' }] },
					isPending: false,
					isLoading: false,
					isFetching: false,
					isError: false,
					error: null,
					refetch: () => new Promise<never>(() => undefined),
				},
}));

// eslint-disable-next-line import/first
import { AccountStatus } from './_account-status';

afterEach(() => {
	cleanup();
	services.failing = false;
});

// Toasts can arrive after the member left the page: their texts are in `common`.
const TOAST_KEYS = [
	'aggregator-resync-no-problem',
	'aggregator-outcome-needs-reconnection',
	'aggregator-outcome-cannot-post',
	'aggregator-outcome-unknown',
	'aggregator-accounts-imported',
	'aggregator-accounts-unreachable',
	'aggregator-resync-not-listed',
	'aggregator-import-not-importable',
	'aggregator-import-not-importable-some',
	'aggregator-import-already-connected',
	'aggregator-import-already-connected-some',
] as const;

const renderStatus = (
	locale: 'en' | 'fr',
	failureReason: string | null,
	lastError: string | null = null,
): HTMLElement => {
	const namespaces = collectI18nNamespaces([
		{ staticData: TenantRoute.options.staticData },
		{ staticData: IntegrationsRoute.options.staticData },
	]);
	const catalogue = locale === 'en' ? resourceEN : resourceFR;
	const resources = Object.fromEntries(
		namespaces.map((namespace) => [namespace, catalogue[namespace]]),
	);
	const i18n = createI18nFromResources(locale, namespaces, {
		[locale]: resources,
	});
	const [row] = toSocialAccountRows({
		data: [
			{
				id: 'a1',
				provider: 'facebook',
				externalAccountId: 'zr-1',
				displayHandle: 'acme-page',
				status: 'needs_reconnect',
				deliveryRoute: 'aggregator',
				aggregatorKind: 'zernio',
				failureReason,
				lastError,
			},
		],
	});
	if (!row) {
		throw new Error('missing row');
	}

	return render(
		createElement(
			I18nextProvider,
			{ i18n },
			createElement('div', { 'data-testid': 'cell' }, [
				createElement(AccountStatus, { row, tenantId: 't1', key: 'status' }),
			]),
		),
	).container;
};

describe('the table status and cause on the Integrations route namespaces', () => {
	test.each(['en', 'fr'] as const)(
		'ItShouldShowTheCauseSentenceOfABrokenImportedPage (%s)',
		(locale) => {
			const cell = renderStatus(locale, 'aggregator_needs_reconnection');

			expect(screen.getByTestId('failure-cause-a1')).toBeTruthy();
			expect(cell.textContent).not.toContain('reason-aggregator');
			expect(cell.textContent).not.toContain('aggregator_needs_reconnection');
			expect(cell.textContent).toContain(
				locale === 'en'
					? 'Zernio reports that this account must be reconnected there. Reconnect it in Zernio, then click “Re-sync”.'
					: 'Zernio signale que ce compte doit y être reconnecté. Reconnectez-le dans Zernio, puis cliquez sur « Re-synchroniser ».',
			);
			expect(cell.textContent).not.toContain('agrégateur');
			expect(cell.textContent).not.toContain('aggregator reports');
		},
	);

	test.each(['en', 'fr'] as const)(
		'ItShouldNotSayReconnectionNeededForAPageThatCannotPost (%s)',
		(locale) => {
			const cell = renderStatus(locale, 'aggregator_cannot_post');

			expect(cell.textContent).not.toContain('status-');
			expect(cell.textContent).not.toContain('reason-aggregator');
			expect(screen.getByTestId('status-pill-needs-reconnect')).toBeTruthy();
			expect(
				screen
					.getByTestId('status-pill-needs-reconnect')
					.textContent?.toLowerCase(),
			).toContain(locale === 'en' ? 'cannot publish' : 'impossible');
		},
	);

	test.each(['en', 'fr'] as const)(
		'ItShouldShowTheCauseWithANeutralNameWhenTheServicesCannotBeLoaded (%s)',
		(locale) => {
			services.failing = true;

			const cell = renderStatus(locale, 'aggregator_needs_reconnection');

			expect(screen.getByTestId('failure-cause-a1')).toBeTruthy();
			expect(cell.textContent).not.toContain('Zernio');
			expect(cell.textContent).toContain(
				locale === 'en'
					? 'The publishing service reports that this account must be reconnected there. Reconnect it in the publishing service, then click “Re-sync”.'
					: 'Le service de publication signale que ce compte doit y être reconnecté. Reconnectez-le dans le service de publication, puis cliquez sur « Re-synchroniser ».',
			);
		},
	);

	test('ItShouldKeepTheProviderTextWhenTheApiSentNoCode', () => {
		renderStatus('en', null, 'Zernio refused the post');

		expect(screen.getByTestId('failure-cause-a1').textContent).toBe(
			'Zernio refused the post',
		);
	});

	test('ItShouldShowNoCauseForAnUnknownCodeWithNoProviderText', () => {
		renderStatus('en', 'brand_new_code');

		expect(screen.queryByTestId('failure-cause-a1')).toBeNull();
	});

	test.each(['en', 'fr'] as const)(
		'ItShouldHaveEveryToastTextWhereverTheMemberWentBeforeTheAnswer (%s)',
		(locale) => {
			// A page that declares no namespace of its own: only the globals.
			const namespaces = collectI18nNamespaces([]);
			const catalogue = locale === 'en' ? resourceEN : resourceFR;
			const i18n = createI18nFromResources(locale, namespaces, {
				[locale]: Object.fromEntries(
					namespaces.map((namespace) => [namespace, catalogue[namespace]]),
				),
			});

			for (const key of TOAST_KEYS) {
				expect(i18n.exists(key, { ns: 'common' })).toBe(true);
			}
			const text = i18n.t('aggregator-resync-no-problem', {
				ns: 'common',
				name: 'Zernio',
				accounts: 'Acme',
			});
			expect(text).toContain('Zernio');
			expect(text).toContain('Acme');
			expect(text.toLowerCase()).not.toContain('paused');
			expect(text.toLowerCase()).not.toContain('publie de nouveau');
		},
	);
});
