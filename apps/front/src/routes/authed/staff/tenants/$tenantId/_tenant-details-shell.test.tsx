/**
 * @vitest-environment jsdom
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { TestLabelMap } from '~/lib/testing/test-label-map';

vi.mock('@tanstack/react-router', () => ({
	Link: ({
		children,
		to,
		params,
		...props
	}: {
		children: ReactNode;
		to: string;
		params?: Record<string, string>;
	}) => {
		// A typed `to` containing a `$` route param segment that ships without
		// matching `params` is a route the real TanStack router can't resolve
		// either — this mock must not silently render it as if it were a
		// working link (that's exactly the untyped-`to` bug this component
		// was fixed to prevent: see the `to`/`params` split in
		// _tenant-details-shell.tsx).
		for (const segment of to.split('/')) {
			if (!segment.startsWith('$')) {
				continue;
			}
			const paramName = segment.slice(1);
			if (!params || !(paramName in params)) {
				throw new Error(
					`Link "to" ("${to}") has a "$${paramName}" segment with no matching "params" entry.`,
				);
			}
		}

		let href = to;
		for (const [key, value] of Object.entries(params ?? {})) {
			href = href.replace(`$${key}`, value);
		}

		return (
			<a href={href} {...props}>
				{children}
			</a>
		);
	},
}));

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) => {
			const labels: TestLabelMap = {
				basics: 'Basics',
				roles: 'Roles',
				invitations: 'Invitations',
				users: 'Users',
				usage: 'Usage',
			};

			return labels[key] ?? key;
		},
		i18n: { language: 'en' },
	}),
}));

import type { StaffTenantDetails } from '~/lib/query/staff-tenants';

import { TenantDetailsPageShell } from './_tenant-details-shell';

const tenant: StaffTenantDetails = {
	id: '11111111-1111-1111-1111-111111111111',
	name: 'Acme Corporation',
	code: 'ACME',
	status: 'Active',
	usersCount: 12,
	maxUsers: 50,
	ownersCount: 4,
	pendingInvitationsCount: 4,
	expiringSoonInvitationsCount: 2,
	rolesCount: 6,
	logoUrl: null,
	legalName: null,
	description: null,
	websiteUrl: null,
	billingEmail: null,
	supportEmail: null,
	defaultLocale: null,
	timezone: null,
	notes: null,
	lastActivityAt: null,
	createdAt: new Date('2026-07-01T09:00:00Z'),
	updatedAt: new Date('2026-07-02T10:00:00Z'),
};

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

describe('TenantDetailsPageShell tabs', () => {
	afterEach(() => {
		cleanup();
	});

	test('renders every tab as a router link, the active one included', () => {
		render(
			<TenantDetailsPageShell
				tenant={tenant}
				activeSection="basics"
				summary="Summary"
				testId="staff-tenant-details-page"
			>
				<div>content</div>
			</TenantDetailsPageShell>,
		);

		const active = screen.getByRole('tab', { name: 'Basics' });
		expect(active.getAttribute('aria-selected')).toBe('true');

		const expectedHrefs: [string, string][] = [
			['Basics', `/staff/tenants/${tenant.id}`],
			['Roles', `/staff/tenants/${tenant.id}/roles`],
			['Invitations', `/staff/tenants/${tenant.id}/invitations`],
			['Users', `/staff/tenants/${tenant.id}/users`],
			['Usage', `/staff/tenants/${tenant.id}/usage`],
		];

		for (const [label, href] of expectedHrefs) {
			const link = screen.getByRole('tab', { name: label });
			expect(link.getAttribute('href')).toBe(href);
		}
	});

	test('source contains no raw anchor tag — tab navigation must go through the router Link, not a hard reload', () => {
		// jsdom shadows the global URL constructor with a browser-relative one, so
		// resolving a sibling file requires node:path against fileURLToPath, not
		// `new URL(relative, import.meta.url)`.
		const testFilePath = fileURLToPath(import.meta.url);
		const sourcePath = join(dirname(testFilePath), '_tenant-details-shell.tsx');
		const source = readFileSync(sourcePath, 'utf8');

		expect(source).not.toMatch(/<a\s+href=/);
	});

	test('defaults to page scroll: no height-bound class, children render unwrapped', () => {
		render(
			<TenantDetailsPageShell
				tenant={tenant}
				activeSection="roles"
				testId="staff-tenant-roles-page"
			>
				<div data-testid="tab-body-marker">content</div>
			</TenantDetailsPageShell>,
		);

		const shell = screen.getByTestId('staff-tenant-roles-page');
		expect(shell.getAttribute('data-body-scroll')).toBe('page');
		expect(shell.className).not.toContain('h-full');
		expect(
			screen.getByTestId('tab-body-marker').closest('.publy-detail-tab-body'),
		).toBeNull();
	});

	test('bodyScroll="contained" height-bounds the shell and wraps children in the table-owns-scroll body', () => {
		render(
			<TenantDetailsPageShell
				tenant={tenant}
				activeSection="users"
				testId="staff-tenant-users-page"
				bodyScroll="contained"
			>
				<div data-testid="tab-body-marker">content</div>
			</TenantDetailsPageShell>,
		);

		const shell = screen.getByTestId('staff-tenant-users-page');
		expect(shell.getAttribute('data-body-scroll')).toBe('contained');
		expect(shell.className).toContain('h-full');
		expect(shell.className).toContain('min-h-0');
		expect(
			screen.getByTestId('tab-body-marker').closest('.publy-detail-tab-body'),
		).not.toBeNull();
	});
});
