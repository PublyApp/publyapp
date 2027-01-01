/**
 * The "Permissions at a glance" rows must show the module names in the UI
 * language. The tab also reads `staff-tenant-roles`; a `t` bound to that hook
 * searches only its FIRST namespace, so the module key came back unchanged and
 * the helper fell back to the English readable label.
 *
 * Real i18next instance and real FR bundle, no mocked `useTranslation`: a test
 * label map would answer the key the component actually asks for and hide the
 * namespace mistake.
 */
/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, expect, test, vi } from 'vitest';

vi.unmock('react-i18next');
import frLocale from '~/i18n/locales/fr';
import { createI18nFromResources } from '~/lib/i18n/react-i18n';
import type { PermissionGroup } from '~/lib/permissions/permission-group-columns';
import type { StaffTenantRoleDetails } from '~/lib/query/staff-tenant-roles';

// Links need a router context this spec does not stand up, and the date
// formatter belongs to another surface: only the glance rows are under test.
vi.mock('@tanstack/react-router', () => ({
	Link: ({
		children,
		to,
		params,
		search: _search,
		...props
	}: {
		children: ReactNode;
		to: string;
		params?: Record<string, string>;
		search?: unknown;
	}) => {
		let href = to;
		for (const [key, value] of Object.entries(params ?? {})) {
			href = href.replace(`$${key}`, value);
		}
		return createElement('a', { href, ...props }, children);
	},
}));

vi.mock('../_tenant-details-shell', () => ({
	formatMonthYear: () => '2026',
}));

import { RoleOverviewTab } from './_role-overview-tab';

const buildGroup = (
	moduleKey: string,
	moduleLabel: string,
	option: { key: string; name: string },
): PermissionGroup => ({
	moduleKey,
	moduleLabel,
	options: [{ ...option, label: option.name, description: null }],
});

const catalog: PermissionGroup[] = [
	buildGroup('channels', 'Channels', {
		key: 'tenant.channels.manage',
		name: 'Manage channels',
	}),
	buildGroup('audit_logs', 'Audit Logs', {
		key: 'tenant.audit_logs.read',
		name: 'Read the audit logs',
	}),
];

const role: StaffTenantRoleDetails = {
	id: '22222222-2222-2222-2222-222222222222',
	name: 'Approvers',
	description: null,
	isDefault: false,
	isFullAccess: false,
	userAccountCount: 0,
	createdAt: new Date('2026-05-10T09:00:00Z'),
	updatedAt: new Date('2026-07-14T10:00:00Z'),
};

afterEach(cleanup);

vi.mock('~/lib/permissions/use-staff-rights', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/permissions/use-staff-rights')>();
	const { VIEWERS } = await import('~/__tests__/support/staff-viewer');
	return {
		...actual,
		useStaffRights: () => ({
			...actual.toStaffRights(VIEWERS.full),
			isReady: true,
		}),
	};
});

test('shows the French module names from the real fr bundle', () => {
	const i18n = createI18nFromResources('fr', ['staff-tenant-roles', 'common'], {
		fr: {
			'staff-tenant-roles': frLocale['staff-tenant-roles'],
			common: frLocale.common,
		},
	});

	render(
		createElement(
			I18nextProvider,
			{ i18n },
			createElement(RoleOverviewTab, {
				tenantId: '11111111-1111-1111-1111-111111111111',
				role,
				permissionKeys: ['tenant.channels.manage'],
				permissionGroups: catalog,
				isCatalogPending: false,
				isCatalogError: false,
				members: [],
				membersPending: false,
				membersError: false,
				locale: 'fr',
				onDeleteRequest: () => {},
				isDeletePending: false,
			}),
		),
	);

	expect(screen.getByText('Canaux')).toBeTruthy();
	expect(screen.getByText("Journaux d'audit")).toBeTruthy();
	expect(screen.queryByText('Channels')).toBeNull();
	expect(screen.queryByText('Audit Logs')).toBeNull();

	// The screen-reader sentence repeats the same translated module name.
	const channelsRow = screen.getByText('Canaux').closest('li');
	expect(channelsRow?.querySelector('.sr-only')?.textContent).toBe(
		'Canaux : 1 sur 1 permission accordée',
	);
});
