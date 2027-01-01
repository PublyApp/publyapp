/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { DataTablePhoneCards } from '~/components/table/data-table-phone-cards';

import { makeOrganizationCard } from './_organizations-columns';

vi.mock('./_use-unlink-companies', () => ({
	useUnlinkTenantUserCompanies: () => ({
		unlink: vi.fn<(ids: string[], done: () => void) => Promise<void>>(),
		isPending: false,
		shouldLogout: false,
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

afterEach(cleanup);

describe('a person organisations phone card', () => {
	test('shows the name, access, status, member since and the remove menu', () => {
		render(
			<DataTablePhoneCards
				testId="t"
				rows={[
					{
						id: 'org-1',
						name: 'Acme Corp',
						logoUrl: null,
						isFullAccess: true,
						canBeChanged: true,
						status: 'Active',
						createdAt: new Date('2026-05-03T00:00:00Z'),
						updatedAt: null,
					},
				]}
				card={makeOrganizationCard((key) => key, 'en', 'user-1')}
			/>,
		);

		expect(screen.getByText('Acme Corp')).toBeTruthy();
		expect(screen.getByText('access')).toBeTruthy();
		expect(screen.getByText('status')).toBeTruthy();
		expect(screen.getByText('member-since')).toBeTruthy();
		expect(screen.getByText('full-access')).toBeTruthy();
		expect(screen.getByText('list-status-active')).toBeTruthy();
		expect(screen.getByText(/2026/)).toBeTruthy();
		expect(screen.getByRole('button', { name: 'actions-for' })).toBeTruthy();
	});
});
