import { describe, expect, test } from 'vitest';
import type { StaffDeadLetterRow } from '~/lib/query/staff-jobs';
import type { StaffRoleRow } from '~/lib/query/staff-roles';
import type { StaffUserRow } from '~/lib/query/staff-users';

import { staffRoleColumns } from './_role-columns';
import { staffUserExportColumns } from './_staff-users-list-config';
import { invitationColumns } from './invitations/_invitations-list-columns';
import {
	getInvitationStatusLabelKey,
	toStaffInvitationRows,
} from './invitations/list-helpers';
import { deadLetterColumns } from './jobs/_jobs-list-config';

const t = (key: string): string => `[${key}]`;

const userRow: StaffUserRow = {
	id: 'user-1',
	email: 'user-1@example.com',
	firstName: 'Sarah',
	lastName: 'Rakoto',
	avatarUrl: null,
	isFullAccess: false,
	canBeChanged: true,
	roles: ['Ops'],
	status: 'Active',
	displayName: 'Sarah Rakoto',
	openSessions: 0,
	lastSignInAt: null,
	invitedByName: null,
	createdAt: null,
};

describe('export status words', () => {
	test('« Export selected » of the staff members writes the label of the screen', () => {
		const status = staffUserExportColumns(t).find(
			(column) => column.header === '[status]',
		);
		expect(status?.getValue(userRow)).toBe('[common:status-active]');
	});

	test('the invitations export writes the label of the screen, not the API word', () => {
		const [row] = toStaffInvitationRows([
			{ id: 'inv-1', email: 'a@example.com' },
		]);
		const column = invitationColumns(t, 'en').find(
			(candidate) => candidate.id === 'status',
		);
		expect(column?.value?.(row!)).toBe(
			t(getInvitationStatusLabelKey(row!.status)),
		);
		expect(column?.value?.(row!)).not.toBe(row!.status);
	});

	test('the roles export writes the type label, not system or custom', () => {
		const role: StaffRoleRow = {
			id: 'r1',
			name: 'Admin',
			description: null,
			userAccountCount: 1,
			isFullAccess: true,
			mayGive: true,
			mayChangeMembers: true,
			icon: 'shield',
			iconTone: 'primary',
		};
		const column = staffRoleColumns(t).find(
			(candidate) => candidate.id === 'type',
		);
		expect(column?.value?.(role)).toBe('[list-role-type-system]');
		expect(column?.value?.({ ...role, isFullAccess: false })).toBe(
			'[list-role-type-custom]',
		);
	});

	test('an empty job state is exported as an empty cell, not a dash', () => {
		const deadLetter: StaffDeadLetterRow = {
			id: 'dl-1',
			originalJobId: null,
			jobType: 'email.send',
			attempts: 3,
			lastError: null,
			externalStateStatus: null,
			triagedAt: null,
			failedAt: null,
			requeuedAsJobId: null,
			requeuedAt: null,
			tenantId: null,
		};
		const column = deadLetterColumns(t, 'en').find(
			(candidate) => candidate.id === 'externalState',
		);
		expect(column?.value?.(deadLetter)).toBe('');
	});
});
