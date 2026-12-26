/**
 * Single source of truth for the tenant (`TenantStatus`) label and tone: the
 * details, dashboard and list wording live in one map with one tone.
 */

import type { TenantStatus } from '@org/client-ts/models/index';

import {
	findByStatus,
	type Status,
	type StatusPillTone,
	type Translate,
} from './status-presentation';

/** The page and the list read the same word; the dashboard legend is plural. */
type TenantStatusEntry = {
	tone: StatusPillTone;
	labelKey: string;
	dashboardLabelKey: string;
};

const TENANT_STATUSES = {
	Pending: {
		tone: 'warning',
		labelKey: 'list-status-pending',
		dashboardLabelKey: 'dashboard-status-pending',
	},
	Active: {
		tone: 'success',
		labelKey: 'list-status-active',
		dashboardLabelKey: 'dashboard-status-active',
	},
	Suspended: {
		tone: 'danger',
		labelKey: 'list-status-suspended',
		dashboardLabelKey: 'dashboard-status-suspended',
	},
} satisfies Record<TenantStatus, TenantStatusEntry>;

export const tenantStatusTone = (status: Status): StatusPillTone =>
	findByStatus(TENANT_STATUSES, status)?.tone ?? 'neutral';

/** Unknown non-empty values stay raw, as before; `null` and empty render empty. */
export const formatTenantStatusLabel = (
	status: Status,
	t: Translate,
): string => {
	const entry = findByStatus(TENANT_STATUSES, status);
	return entry ? t(entry.labelKey) : (status ?? '');
};

/** Unknown values render the dashboard em-dash, so the donut needs no null check. */
export const formatTenantDashboardStatusLabel = (
	status: Status,
	t: Translate,
): string => {
	const entry = findByStatus(TENANT_STATUSES, status);
	return entry ? t(entry.dashboardLabelKey) : '—';
};

/** Unknown values stay raw, as the tenants list did before. */
export const formatTenantListStatusLabel = formatTenantStatusLabel;
