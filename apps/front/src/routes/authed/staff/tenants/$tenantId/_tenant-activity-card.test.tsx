/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { DataTablePhoneCards } from '~/components/table/data-table-phone-cards';
import type { TenantActivityRow } from '~/lib/query/staff-tenant-activity';

import { makeTenantActivityCard } from './_tenant-activity-card';

afterEach(cleanup);

const row = (over: Partial<TenantActivityRow> = {}): TenantActivityRow => ({
	id: 'evt-1',
	action: 'user.login',
	userName: 'Ada Admin',
	userEmail: 'ada@example.com',
	ipAddress: '10.0.0.1',
	targetId: 'target-9',
	createdAt: new Date('2026-12-01T10:00:00Z'),
	...over,
});

const show = (rows: TenantActivityRow[]) =>
	render(
		<DataTablePhoneCards
			testId="t"
			rows={rows}
			card={makeTenantActivityCard((key) => key, 'en')}
		/>,
	);

describe('tenant activity phone card', () => {
	test('shows every value of the row once, each under its label', () => {
		show([row()]);

		expect(screen.getByText('user.login')).toBeTruthy();
		expect(screen.getByText('evt-1')).toBeTruthy();
		for (const label of [
			'common:user',
			'common:target-id',
			'common:ip-address',
			'common:created-at',
		]) {
			expect(screen.getByText(label)).toBeTruthy();
		}
		expect(screen.getByText('Ada Admin')).toBeTruthy();
		expect(screen.getByText('ada@example.com')).toBeTruthy();
		expect(screen.getByText('target-9')).toBeTruthy();
		expect(screen.getByText('10.0.0.1')).toBeTruthy();
	});

	test('a value the event does not have reads as the table does', () => {
		show([row({ targetId: null, ipAddress: null })]);

		expect(screen.getAllByText('-')).toHaveLength(2);
	});

	test('has no open link: the table row opens nothing', () => {
		show([row()]);

		expect(screen.queryByRole('link')).toBeNull();
	});
});
