/**
 * @vitest-environment jsdom
 */
// The Integrations page is the only place that mounts ReconnectBanner. Real catalogues,
// restricted to the namespaces that route declares (plus its tenant parent and the
// globals), exactly like the root loader: a sentence kept in another namespace would
// reach the screen as its raw key.
import { cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, describe, expect, test, vi } from 'vitest';

vi.unmock('react-i18next');
import resourceEN from '~/i18n/locales/en';
import resourceFR from '~/i18n/locales/fr';
import { createI18nFromResources } from '~/lib/i18n/react-i18n';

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

// eslint-disable-next-line import/first
import { ReconnectBanner } from './reconnect-banner';

afterEach(cleanup);

const renderOnIntegrationsRoute = (
	locale: 'en' | 'fr',
	failureReason: string,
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

	render(
		createElement(
			I18nextProvider,
			{ i18n },
			createElement(ReconnectBanner, {
				accounts: [
					{
						id: 'a1',
						displayHandle: 'acme-page',
						lastError: null,
						failureReason,
					},
				],
				hasManagePermission: true,
				onReconnect: () => {},
			}),
		),
	);
	return screen.getByTestId('reconnect-banner');
};

describe('reconnect banner copy on the Integrations route namespaces', () => {
	test.each(['en', 'fr'] as const)(
		'ItShouldShowTheSentenceNotARawKeyForAnAggregatorReason (%s)',
		(locale) => {
			const banner = renderOnIntegrationsRoute(
				locale,
				'aggregator_needs_reconnection',
			);

			expect(banner.textContent).not.toContain('reason-aggregator');
			expect(banner.textContent).not.toContain('aggregator_needs_reconnection');
			expect(banner.textContent).toContain(
				locale === 'en' ? 'reconnected there' : 'reconnecté',
			);
		},
	);

	test.each(['en', 'fr'] as const)(
		'ItShouldNotAskToReconnectAPageThatCannotPost (%s)',
		(locale) => {
			const banner = renderOnIntegrationsRoute(
				locale,
				'aggregator_cannot_post',
			);

			expect(banner.textContent).not.toContain('reason-aggregator');
			expect(banner.textContent).not.toContain('banner-title');
			expect(banner.textContent?.toLowerCase()).not.toContain(
				locale === 'en' ? 'reconnect' : 'reconnect',
			);
			expect(screen.queryByTestId('reconnect-banner-action')).toBeNull();
		},
	);
});
