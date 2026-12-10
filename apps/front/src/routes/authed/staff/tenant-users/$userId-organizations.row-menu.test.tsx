/** @vitest-environment jsdom */
/**
 * Row « … » menu of the staff user organisations tab: it must offer
 * « Remove from organization » (it used to open empty) and the confirm button
 * must read « Remove » / « Retirer », never « Supprimer ». Real en/fr bundles.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';
import { createElement } from 'react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, describe, expect, test, vi } from 'vitest';

vi.unmock('react-i18next');
import enLocale from '~/i18n/locales/en';
import frLocale from '~/i18n/locales/fr';
import { createI18nFromResources } from '~/lib/i18n/react-i18n';

const mocks = vi.hoisted(() => ({
	unlink:
		vi.fn<
			(input: {
				userId: string;
				tenantIds: string[];
			}) => Promise<{ succeededCount: number; failedCount: number }>
		>(),
}));

vi.mock('~/lib/query/staff-global-tenant-users', () => ({
	invalidateGlobalTenantUsers: () => Promise.resolve(),
	toGlobalTenantUserCompanyRows: vi.fn<() => string[]>(),
	useBulkUnlinkGlobalTenantUserCompaniesMutation: () => ({
		mutateAsync: mocks.unlink,
		isPending: false,
	}),
}));

vi.mock('../tenants/$tenantId/_tenant-display', () => ({
	formatTenantStatusLabel: (status: string) => status,
}));

import { buildOrganizationColumns } from './_organizations-columns';

const RESOURCES = {
	en: { common: enLocale.common },
	fr: { common: frLocale.common },
};

const renderActionsCell = (language: 'en' | 'fr') => {
	const i18n = createI18nFromResources(language, ['common'], RESOURCES);
	const columns = buildOrganizationColumns((key) => key, language, 'user-1');
	const actions = columns.find((column) => column.id === 'actions');
	const cell = actions?.cell as (ctx: unknown) => React.ReactNode;
	const row = { original: { id: 'org-1', name: 'Acme' } };
	render(
		createElement(
			I18nextProvider,
			{ i18n },
			createElement(
				QueryClientProvider,
				{ client: new QueryClient() },
				cell({ row }),
			),
		),
	);
};

const openMenu = async (name: string) => {
	const trigger = await screen.findByRole('button', { name, expanded: false });
	fireEvent.click(trigger);
	await waitFor(() =>
		expect(trigger.getAttribute('aria-expanded')).toBe('true'),
	);
};

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

describe('organisations row menu', () => {
	test('(en) menu offers remove, confirm says Remove and unlinks the row', async () => {
		mocks.unlink.mockResolvedValue({ succeededCount: 1, failedCount: 0 });
		renderActionsCell('en');
		await openMenu('Actions for Acme');
		fireEvent.click(
			await screen.findByRole('menuitem', { name: 'Remove from organization' }),
		);
		const confirm = await screen.findByRole('button', { name: 'Remove' });
		expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
		fireEvent.click(confirm);
		await waitFor(() =>
			expect(mocks.unlink).toHaveBeenCalledWith({
				userId: 'user-1',
				tenantIds: ['org-1'],
			}),
		);
	});

	test('(fr) confirm says Retirer, not Supprimer', async () => {
		renderActionsCell('fr');
		await openMenu('Actions pour Acme');
		fireEvent.click(
			await screen.findByRole('menuitem', {
				name: "Retirer de l'organisation",
			}),
		);
		expect(await screen.findByRole('button', { name: 'Retirer' })).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'Supprimer' })).toBeNull();
	});
});
