/**
 * The organisations list's status glyphs. Components only, so Fast Refresh
 * keeps working here (react-doctor `only-export-components`); the pure helpers
 * and constants live in `_tenants-list-config.tsx`.
 */

import {
	IconArchive,
	IconCircleCheck,
	IconCircleX,
	IconClock,
} from '@tabler/icons-react';
import { StatusPill } from '~/components/ui/product-page';
import type { StaffTenantRow } from '~/lib/query/staff-tenants';
import {
	formatTenantListStatusLabel,
	tenantStatusTone,
} from '~/lib/tenant-status';
import { cn } from '~/lib/utils';

export type TenantStatusFilterKey =
	| 'active'
	| 'pending'
	| 'suspended'
	| 'archived';

const STATUS_ICON = {
	active: IconCircleCheck,
	pending: IconClock,
	suspended: IconCircleX,
	archived: IconArchive,
} satisfies Record<TenantStatusFilterKey, typeof IconCircleCheck>;

const STATUS_TEXT = {
	active: 'text-[var(--publy-chip-active-text)]',
	pending: 'text-[var(--publy-chip-pending-text)]',
	suspended: 'text-[var(--publy-chip-suspended-text)]',
	archived: 'text-muted-foreground',
} satisfies Record<TenantStatusFilterKey, string>;

export const StatusIcon = ({ status }: { status: TenantStatusFilterKey }) => {
	const Icon = STATUS_ICON[status];
	return (
		<Icon
			aria-hidden="true"
			className={cn('size-4 shrink-0', STATUS_TEXT[status])}
		/>
	);
};

/** The archived row's own copy; `archived` is not a `TenantStatus` member. */
const ARCHIVED_STATUS_LABEL_KEY = 'list-status-archived';

/** The row's status pill. An archived organisation reads « Archivée » whatever
 * its last live status was, so it is never mistaken for a suspended one. */
export const TenantStatusBadge = ({
	row,
	statusKey,
	t,
}: {
	row: StaffTenantRow;
	statusKey: TenantStatusFilterKey | null;
	t: (key: string) => string;
}) => {
	if (row.deletedAt !== null) {
		return (
			<StatusPill tone="neutral">{t(ARCHIVED_STATUS_LABEL_KEY)}</StatusPill>
		);
	}
	if (!statusKey) {
		return null;
	}
	const label =
		statusKey === 'archived'
			? t(ARCHIVED_STATUS_LABEL_KEY)
			: formatTenantListStatusLabel(statusKey, t);
	return <StatusPill tone={tenantStatusTone(row.status)}>{label}</StatusPill>;
};
