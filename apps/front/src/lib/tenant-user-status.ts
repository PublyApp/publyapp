import type { BadgeTone } from '@radandevist/radan-ui/badge';
/**
 * Single source of truth for the tenant-user (`TenantUserStatus`) label and
 * tone: member surfaces and the global header read it.
 */

import type { TenantUserStatus } from '@org/client-ts/models/index';

import {
	findByStatus,
	type Status,
	type Translate,
} from './status-presentation';

const TENANT_USER_STATUSES = {
	Active: { tone: 'success', labelKey: 'status-active' },
	Suspended: { tone: 'danger', labelKey: 'status-suspended' },
	GloballySuspended: {
		tone: 'danger',
		labelKey: 'status-globally-suspended',
	},
} satisfies Record<TenantUserStatus, { tone: BadgeTone; labelKey: string }>;

export const tenantUserStatusTone = (status: Status): BadgeTone =>
	findByStatus(TENANT_USER_STATUSES, status)?.tone ?? 'neutral';

/** Unknown non-empty values stay raw; `null` falls back to `status-unknown`
 * and an empty string renders empty (`??` only catches null and undefined). */
export const formatTenantUserStatusLabel = (
	status: Status,
	t: Translate,
): string => {
	const entry = findByStatus(TENANT_USER_STATUSES, status);
	return entry ? t(entry.labelKey) : (status ?? t('status-unknown'));
};

/** Unknown / missing values fall back to `status-unknown`. */
export const formatGlobalTenantUserStatusLabel = (
	status: Status,
	t: Translate,
): string =>
	t(findByStatus(TENANT_USER_STATUSES, status)?.labelKey ?? 'status-unknown');
