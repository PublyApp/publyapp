/**
 * Single source of truth for the tenant (`TenantStatus`) label and tone.
 * Every staff tenant surface imports from here — never define a local copy.
 *
 * Three surface copies exist on purpose and are preserved verbatim:
 * `details` (canonical), `dashboard` (feminine plural in French, it labels
 * organisations) and `list` (the tenants list's own keys). Only the copy
 * differs; the tone is the same status tone everywhere.
 */

import {
	TenantStatusObject,
	type TenantStatus,
} from '@org/client-ts/models/index';

import {
	normalizeStatusToken,
	type StatusPillTone,
	type StatusPresentation,
} from './status-presentation';

type Translate = (key: string) => string;

/** Canonical copy: tenant details, organisation card, previews, pickers. */
const TENANT_STATUS_PRESENTATION = {
	Pending: { tone: 'warning', labelKey: 'status-pending' },
	Active: { tone: 'success', labelKey: 'status-active' },
	Suspended: { tone: 'danger', labelKey: 'status-suspended' },
} satisfies Record<TenantStatus, StatusPresentation>;

/** Dashboard copy (FR feminine plural: « Actives », « Suspendues »). */
const TENANT_DASHBOARD_STATUS_PRESENTATION = {
	Pending: { tone: 'warning', labelKey: 'dashboard-status-pending' },
	Active: { tone: 'success', labelKey: 'dashboard-status-active' },
	Suspended: { tone: 'danger', labelKey: 'dashboard-status-suspended' },
} satisfies Record<TenantStatus, StatusPresentation>;

/** Tenants-list copy (FR « Active », « Suspendue »). */
const TENANT_LIST_STATUS_PRESENTATION = {
	Pending: { tone: 'warning', labelKey: 'list-status-pending' },
	Active: { tone: 'success', labelKey: 'list-status-active' },
	Suspended: { tone: 'danger', labelKey: 'list-status-suspended' },
} satisfies Record<TenantStatus, StatusPresentation>;

/** Retired wire token the dashboard already localised. It is not a
 * `TenantStatus` member (the generated enum is authoritative), but it can
 * still arrive from an old row and must keep rendering its own copy. */
const TENANT_RETIRED_GLOBALLY_SUSPENDED: StatusPresentation = {
	tone: 'danger',
	labelKey: 'status-globally-suspended',
};

const TENANT_STATUS_VALUES = Object.values(TenantStatusObject);

const findTenantStatus = (
	status: string | null | undefined,
): TenantStatus | null => {
	const token = normalizeStatusToken(status);
	if (token === '') {
		return null;
	}
	for (const value of TENANT_STATUS_VALUES) {
		if (normalizeStatusToken(value) === token) {
			return value;
		}
	}
	return null;
};

/** Internal helper: no surface outside this module needs the raw pair. */
const tenantStatusPresentation = (
	status: string | null | undefined,
): StatusPresentation | null => {
	const value = findTenantStatus(status);
	if (value === null) {
		return null;
	}
	return TENANT_STATUS_PRESENTATION[value];
};

/**
 * The tenant status tone. The retired globally-suspended token keeps its
 * `danger` tone on every surface (that is what the shared tone map produced).
 */
export const tenantStatusTone = (
	status: string | null | undefined,
): StatusPillTone => {
	const presentation = tenantStatusPresentation(status);
	if (presentation !== null) {
		return presentation.tone;
	}
	if (normalizeStatusToken(status) === 'globallysuspended') {
		return 'danger';
	}
	return 'neutral';
};

/** Canonical tenant status label. Unknown non-empty values stay raw, exactly
 * as the previous formatter rendered them; `null` / empty render empty. */
export const formatTenantStatusLabel = (
	status: string | null | undefined,
	t: Translate,
): string => {
	const presentation = tenantStatusPresentation(status);
	return presentation === null ? (status ?? '') : t(presentation.labelKey);
};

/**
 * Dashboard label. Both forms have a real caller: the donut legend passes an
 * enum member and needs a non-null label, while the tenant rows pass a
 * nullable API status and render `null` as the shared unknown value.
 */
export function formatTenantDashboardStatusLabel(
	status: TenantStatus,
	t: Translate,
): string;
export function formatTenantDashboardStatusLabel(
	status: string | null | undefined,
	t: Translate,
): string | null;
export function formatTenantDashboardStatusLabel(
	status: string | null | undefined,
	t: Translate,
): string | null {
	const value = findTenantStatus(status);
	if (value !== null) {
		return t(TENANT_DASHBOARD_STATUS_PRESENTATION[value].labelKey);
	}
	if (normalizeStatusToken(status) === 'globallysuspended') {
		return t(TENANT_RETIRED_GLOBALLY_SUSPENDED.labelKey);
	}
	return null;
}

/** Tenants-list label. Unknown values stay raw, as the list did before. */
export const formatTenantListStatusLabel = (
	status: string | null | undefined,
	t: Translate,
): string => {
	const value = findTenantStatus(status);
	if (value === null) {
		return status ?? '';
	}
	return t(TENANT_LIST_STATUS_PRESENTATION[value].labelKey);
};
