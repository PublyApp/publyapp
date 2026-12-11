import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { GLOBAL_I18N_NAMESPACES } from '@org/shared-ts/lib/i18n/namespaces';
import type { I18nLoadResult } from '@org/shared-ts/lib/i18n/shared';

import enCommon from '../../../../../packages/shared-ts/src/lib/i18n/json/common.en.json';
import frCommon from '../../../../../packages/shared-ts/src/lib/i18n/json/common.fr.json';
import { OfflineView } from '../../components/error-views/OfflineView';
import {
	rememberResources,
	withLastKnownResources,
} from './last-known-resources';
import { createI18nFromResources } from './react-i18n';

// The setup file stubs `useTranslation` to echo keys; this test needs the real resources.
vi.unmock('react-i18next');

vi.mock('@tanstack/react-router', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('@tanstack/react-router')>();
	return {
		...actual,
		Link: ({ children, ...props }: React.ComponentProps<'a'>) => (
			<a {...props}>{children}</a>
		),
		useRouter: () => ({ invalidate: vi.fn<() => Promise<void>>() }),
	};
});

afterEach(cleanup);

const failedLoad: I18nLoadResult = {
	namespaces: [...GLOBAL_I18N_NAMESPACES],
	resources: { fr: { common: {}, 'response-message': {}, validation: {} } },
	namespaceLoadError: 'Failed to fetch dynamically imported module',
};

describe('withLastKnownResources', () => {
	test('offline view renders French text, not keys, after a failed load', () => {
		rememberResources('fr', { fr: { common: frCommon } });
		const recovered = withLastKnownResources('fr', failedLoad);
		const i18n = createI18nFromResources(
			'fr',
			recovered.namespaces,
			recovered.resources,
		);

		render(
			<QueryClientProvider client={new QueryClient()}>
				<I18nextProvider i18n={i18n}>
					<OfflineView embedded={false} />
				</I18nextProvider>
			</QueryClientProvider>,
		);

		expect(screen.queryByText('offline-title')).toBeNull();
		expect(screen.getByText(frCommon['offline-title'])).toBeTruthy();
		expect(recovered.namespaceLoadError).toBe(failedLoad.namespaceLoadError);
	});

	test('without any remembered catalogue the failed result is unchanged in content', () => {
		const recovered = withLastKnownResources('en', failedLoad);
		expect(recovered.resources.en?.common).toEqual({});
		expect(enCommon['offline-title']).toBeTypeOf('string');
	});

	test('a successful load is remembered for the next failure', () => {
		withLastKnownResources('en', {
			namespaces: ['common'],
			resources: { en: { common: enCommon } },
			namespaceLoadError: null,
		});
		const recovered = withLastKnownResources('en', {
			...failedLoad,
			resources: { en: { common: {} } },
		});
		expect(recovered.resources.en?.common).toEqual(enCommon);
	});
});
