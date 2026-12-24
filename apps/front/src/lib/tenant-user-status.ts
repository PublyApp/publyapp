/**
 * Single source of truth for the tenant-user (`TenantUserStatus`) label and
 * tone. Member surfaces and the global tenant-user header both import from
 * here.
 */

import {
	TenantUserStatusObject,
	type TenantUserStatus,
} from '@org/client-ts/models/index';

import {
	normalizeStatusToken,
	type StatusPillTone,
	type StatusPresentation,
} from './status-presentation';

type Translate = (key: string) => string;

const TENANT_USER_STATUS_PRESENTATION = {
	Active: { tone: 'success', labelKey: 'status-active' },
	Suspended: { tone: 'danger', labelKey: 'status-suspended' },
	GloballySuspended: {
		tone: 'danger',
		labelKey: 'status-globally-suspended',
	},
} satisfies Record<TenantUserStatus, StatusPresentation>;

const TENANT_USER_STATUS_VALUES = Object.values(TenantUserStatusObject);

const findTenantUserStatus = (
	status: string | null | undefined,
): TenantUserStatus | null => {
	const token = normalizeStatusToken(status);
	if (token === '') {
		return null;
	}
	for (const value of TENANT_USER_STATUS_VALUES) {
		if (normalizeStatusToken(value) === token) {
			return value;
		}
	}
	return null;
};

/** Internal helper: no surface outside this module needs the raw pair. */
const tenantUserStatusPresentation = (
	status: string | null | undefined,
): StatusPresentation | null => {
	const value = findTenantUserStatus(status);
	if (value === null) {
		return null;
	}
	return TENANT_USER_STATUS_PRESENTATION[value];
};

export const tenantUserStatusTone = (
	status: string | null | undefined,
): StatusPillTone => tenantUserStatusPresentation(status)?.tone ?? 'neutral';

/**
 * Member-surface label. Unknown non-empty values stay raw (the previous
 * member formatter did that); `null` / empty fall back to `status-unknown`.
 */
export const formatTenantUserStatusLabel = (
	status: string | null | undefined,
	t: Translate,
): string => {
	const presentation = tenantUserStatusPresentation(status);
	if (presentation !== null) {
		return t(presentation.labelKey);
	}
	return status ?? t('status-unknown');
};

/**
 * Global tenant-user header label. Unknown / missing values fall back to
 * `status-unknown` (the previous global formatter never printed a raw value).
 */
export const formatGlobalTenantUserStatusLabel = (
	status: string | null | undefined,
	t: Translate,
): string => {
	const presentation = tenantUserStatusPresentation(status);
	if (presentation === null) {
		return t('status-unknown');
	}
	return t(presentation.labelKey);
};
