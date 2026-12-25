import { IconHash } from '@tabler/icons-react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { ListColumn } from '~/components/list/list-types';
import type { downloadFile } from '~/utils/download-file';

const mocks = vi.hoisted(() => ({
	downloadFile: vi.fn<typeof downloadFile>(),
}));

vi.mock('~/utils/download-file', () => ({
	downloadFile: mocks.downloadFile,
	formatExportDateStamp: () => '2026-07-14',
}));

import { exportStaffRoleRows } from './_role-columns';
import { exportStaffUserRows } from './_staff-users-list-config';
import { exportTenantRows } from './_tenants-list-config';
import { exportInvitationRows } from './invitations/_invitations-list-config';
import { exportJobRows } from './jobs/_jobs-list-config';

const t = (key: string) => key;

const jobColumns: ListColumn<string>[] = ['one', 'two'].map((id) => ({
	id,
	header: id,
	icon: IconHash,
	cell: () => null,
}));

const exports = {
	roles: (language: string) => exportStaffRoleRows([], t, language),
	'staff users': (language: string) => exportStaffUserRows([], t, language),
	organisations: (language: string) => exportTenantRows([], t, language),
	invitations: (language: string) => exportInvitationRows([], t, language),
	jobs: (language: string) =>
		exportJobRows([], jobColumns, t, 'file', language),
};

const writtenHeader = (): string => {
	const data = mocks.downloadFile.mock.calls[0]?.[0].data;
	return (
		String(typeof data === 'string' ? data : '')
			.slice(1)
			.split('\r\n')[0] ?? ''
	);
};

describe.each(Object.entries(exports))('%s export', (_name, run) => {
	beforeEach(() => {
		mocks.downloadFile.mockClear();
	});

	test('uses semicolons in French', () => {
		run('fr');

		expect(writtenHeader()).toContain(';');
		expect(writtenHeader()).not.toContain(',');
	});

	test('uses commas in English', () => {
		run('en');

		expect(writtenHeader()).toContain(',');
		expect(writtenHeader()).not.toContain(';');
	});
});
