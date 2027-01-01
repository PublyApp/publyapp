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

type UnlinkResult = {
	succeededCount: number;
	failedCount: number;
	failedItems?: { tenantId: string | null; error: string | null }[];
};
type ToastFn = (message: string, description?: string) => void;

const mocks = vi.hoisted(() => ({
	unlink:
		vi.fn<
			(input: { userId: string; tenantIds: string[] }) => Promise<UnlinkResult>
		>(),
	invalidate: vi.fn<() => Promise<void>>(),
	toastSuccess: vi.fn<ToastFn>(),
	toastError: vi.fn<ToastFn>(),
}));

vi.mock('~/lib/query/staff-global-tenant-users', () => ({
	invalidateGlobalTenantUsers: mocks.invalidate,
	toGlobalTenantUserBulkUnlinkSummary: (result: UnlinkResult) => ({
		failedItems: [],
		...result,
	}),
	useBulkUnlinkGlobalTenantUserCompaniesMutation: () => ({
		mutateAsync: mocks.unlink,
		isPending: false,
	}),
}));

vi.mock('~/lib/permissions/use-staff-rights', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/permissions/use-staff-rights')>();
	const { VIEWERS } = await import('~/__tests__/support/staff-viewer');
	return {
		...actual,
		useStaffRights: () => actual.toStaffRights(VIEWERS.full),
	};
});

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	displayLocalMutationFailure: vi.fn<() => Promise<void>>(),
	toastLocalMutationResult: {
		success: mocks.toastSuccess,
		error: mocks.toastError,
	},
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
	const row = {
		original: { id: 'org-1', name: 'Acme', canBeChanged: true },
	};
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

const confirmRemoval = async (
	language: 'en' | 'fr',
	labels: { trigger: string; item: string; confirm: string },
) => {
	renderActionsCell(language);
	await openMenu(labels.trigger);
	fireEvent.click(await screen.findByRole('menuitem', { name: labels.item }));
	const confirm = await screen.findByRole('button', { name: labels.confirm });
	fireEvent.click(confirm);
	return confirm;
};

const EN = {
	trigger: 'Actions for Acme',
	item: 'Remove from organization',
	confirm: 'Remove',
};
const FR = {
	trigger: 'Actions pour Acme',
	item: "Retirer de l'organisation",
	confirm: 'Retirer',
};

describe('organisations row menu', () => {
	test('(en) remove unlinks the row, refreshes and toasts the removal', async () => {
		mocks.unlink.mockResolvedValue({ succeededCount: 1, failedCount: 0 });
		await confirmRemoval('en', EN);
		await waitFor(() => expect(mocks.invalidate).toHaveBeenCalledTimes(1));
		expect(mocks.unlink).toHaveBeenCalledWith({
			userId: 'user-1',
			tenantIds: ['org-1'],
		});
		expect(mocks.toastSuccess).toHaveBeenCalledWith(
			'Successfully removed this user from 1 organization.',
			undefined,
		);
		expect(mocks.toastError).not.toHaveBeenCalled();
	});

	test('(en) a refused call reads the lists again, so the offer follows the rights', async () => {
		mocks.unlink.mockRejectedValue(new Error('forbidden'));
		await confirmRemoval('en', EN);
		await waitFor(() => expect(mocks.invalidate).toHaveBeenCalledTimes(1));
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
	});

	test('(fr) confirm says Retirer and the toast says retiré, not supprimé', async () => {
		mocks.unlink.mockResolvedValue({ succeededCount: 1, failedCount: 0 });
		await confirmRemoval('fr', FR);
		await waitFor(() => expect(mocks.toastSuccess).toHaveBeenCalledTimes(1));
		expect(mocks.toastSuccess.mock.calls[0]?.[0]).toBe(
			'Utilisateur retiré de 1 organisation avec succès.',
		);
		expect(screen.queryByRole('button', { name: 'Supprimer' })).toBeNull();
	});

	test('(en) a refused removal (last admin) shows an error, never a success', async () => {
		mocks.unlink.mockResolvedValue({ succeededCount: 0, failedCount: 1 });
		await confirmRemoval('en', EN);
		await waitFor(() => expect(mocks.toastError).toHaveBeenCalledTimes(1));
		expect(mocks.toastError).toHaveBeenCalledWith(
			'Removed organizations: 0 · Failed: 1',
			undefined,
		);
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
	});

	test('(en) a refused row shows the API reason', async () => {
		mocks.unlink.mockResolvedValue({
			succeededCount: 0,
			failedCount: 1,
			failedItems: [
				{
					tenantId: 'org-1',
					error: 'Cannot remove the last admin from the tenant',
				},
			],
		});
		await confirmRemoval('en', EN);
		await waitFor(() =>
			expect(mocks.toastError).toHaveBeenCalledWith(
				'Removed organizations: 0 · Failed: 1',
				'Cannot remove the last admin of this organization.',
			),
		);
	});

	test('(en) the dialog closes before the refetch ends, so a second click sends nothing', async () => {
		mocks.unlink.mockResolvedValue({ succeededCount: 1, failedCount: 0 });
		mocks.invalidate.mockReturnValueOnce(new Promise<void>(() => undefined));
		const confirm = await confirmRemoval('en', EN);
		await waitFor(() => expect(mocks.invalidate).toHaveBeenCalledTimes(1));
		fireEvent.click(confirm);
		await waitFor(() =>
			expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull(),
		);
		expect(mocks.unlink).toHaveBeenCalledTimes(1);
	});

	test('(fr) a refused row shows the reason in French', async () => {
		mocks.unlink.mockResolvedValue({
			succeededCount: 0,
			failedCount: 1,
			failedItems: [
				{
					tenantId: 'org-1',
					error: 'Cannot remove the last admin from the tenant',
				},
			],
		});
		await confirmRemoval('fr', FR);
		await waitFor(() =>
			expect(mocks.toastError).toHaveBeenCalledWith(
				'Organisations retirées : 0 · En échec : 1',
				'Impossible de retirer le dernier administrateur de cette organisation.',
			),
		);
	});

	test('(en) an unknown refusal text shows no reason', async () => {
		mocks.unlink.mockResolvedValue({
			succeededCount: 0,
			failedCount: 1,
			failedItems: [{ tenantId: 'org-1', error: 'Something odd' }],
		});
		await confirmRemoval('en', EN);
		await waitFor(() =>
			expect(mocks.toastError).toHaveBeenCalledWith(
				'Removed organizations: 0 · Failed: 1',
				undefined,
			),
		);
	});
});
