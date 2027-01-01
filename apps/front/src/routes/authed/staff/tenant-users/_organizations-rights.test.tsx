/**
 * @vitest-environment jsdom
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { buildOrganizationColumns } from './_organizations-columns';

const mocks = vi.hoisted(() => ({
	viewer:
		'full' as keyof typeof import('~/__tests__/support/staff-viewer').VIEWERS,
}));

vi.mock('~/lib/permissions/use-staff-rights', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/permissions/use-staff-rights')>();
	const { VIEWERS } = await import('~/__tests__/support/staff-viewer');
	return {
		...actual,
		useStaffRights: () => actual.toStaffRights(VIEWERS[mocks.viewer]),
	};
});
vi.mock('./_use-unlink-companies', () => ({
	useUnlinkTenantUserCompanies: () => ({
		unlink: vi.fn<(ids: string[], done: () => void) => Promise<void>>(),
		isPending: false,
		shouldLogout: false,
	}),
}));

const renderActionsCell = (canBeChanged: boolean) => {
	const columns = buildOrganizationColumns((key) => key, 'en', 'user-1');
	const cell = columns.find((column) => column.id === 'actions')?.cell as (
		context: unknown,
	) => React.ReactNode;
	render(
		<QueryClientProvider client={new QueryClient()}>
			{cell({ row: { original: { id: 'org-1', name: 'Acme', canBeChanged } } })}
		</QueryClientProvider>,
	);
};

describe('the organisations row menu follows the viewer rights', () => {
	afterEach(() => {
		cleanup();
		mocks.viewer = 'full';
	});

	test('is offered when the viewer may unlink the membership', () => {
		renderActionsCell(true);

		expect(
			screen.getByTestId('tenant-user-company-actions-org-1'),
		).toBeTruthy();
	});

	test('is not offered for a membership the API says the viewer may not change', () => {
		renderActionsCell(false);

		expect(
			screen.queryByTestId('tenant-user-company-actions-org-1'),
		).toBeNull();
	});

	test('is not offered to a read-only viewer', () => {
		mocks.viewer = 'readOnly';
		renderActionsCell(true);

		expect(
			screen.queryByTestId('tenant-user-company-actions-org-1'),
		).toBeNull();
	});
});
