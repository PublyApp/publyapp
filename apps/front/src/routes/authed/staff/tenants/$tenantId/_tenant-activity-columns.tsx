import { IconActivity, IconTarget, IconWorld } from '@tabler/icons-react';
import { COLUMN_ICONS } from '~/components/table/column-icons';
import type { ColumnDef } from '~/components/table/column-type';
import type { TenantActivityRow } from '~/lib/query/staff-tenant-activity';
import { formatDateTime } from '~/utils/format-time';

/** Column definitions for the tenant activity table. Lives outside the route
 * file so `activity.tsx` exports only its route (react-doctor rung 2, #1417). */
export const makeTenantActivityColumns = (
	t: (key: string, options?: Record<string, unknown>) => string,
	locale: string,
): ColumnDef<TenantActivityRow>[] => [
	{
		id: 'event',
		header: t('common:event'),
		enableSorting: false,
		meta: { icon: IconActivity, icon: IconActivity, width: 260 },
		cell: ({ row }) => (
			<div className="min-w-0">
				<span
					className="block truncate font-mono text-[13px] font-medium"
					title={row.original.action ?? undefined}
				>
					{/* data-honesty-ignore: a tenant activity row's missing action key renders as a no-value dash, not fabricated identity data */}
					{row.original.action || '-'}
				</span>
				<span
					className="block truncate font-mono text-xs text-muted-foreground"
					title={row.original.id}
				>
					{row.original.id}
				</span>
			</div>
		),
	},
	{
		id: 'user',
		header: t('common:user'),
		enableSorting: false,
		meta: {
			icon: COLUMN_ICONS.person,
			icon: COLUMN_ICONS.person,
			width: 220,
			hideBelow: 768,
		},
		cell: ({ row }) => (
			<div className="min-w-0">
				<span
					className="block truncate font-normal"
					title={row.original.userName ?? undefined}
				>
					{/* data-honesty-ignore: a hard-deleted user has no surviving row (orphaned FK), so the no-value dash is not fabricated identity data */}
					{row.original.userName || '-'}
				</span>
				<span
					className="block truncate text-xs text-muted-foreground"
					title={row.original.userEmail ?? undefined}
				>
					{/* data-honesty-ignore: a hard-deleted user has no surviving row (orphaned FK), so the no-value dash is not fabricated identity data */}
					{row.original.userEmail || '-'}
				</span>
			</div>
		),
	},
	{
		id: 'target-id',
		header: t('common:target-id'),
		accessorKey: 'targetId',
		enableSorting: false,
		meta: { icon: IconTarget, icon: IconTarget, width: 160, hideBelow: 768 },
		cell: ({ getValue }) => {
			const targetId = getValue<string | null>();
			return (
				<span
					className="block max-w-35 truncate font-mono text-xs text-muted-foreground"
					title={targetId ?? undefined}
				>
					{/* data-honesty-ignore: target id is a documented OPTIONAL field — an event without a target has none, not fabricated identity data */}
					{targetId || '-'}
				</span>
			);
		},
	},
	{
		id: 'ip-address',
		header: t('common:ip-address'),
		accessorKey: 'ipAddress',
		enableSorting: false,
		meta: { icon: IconWorld, icon: IconWorld, width: 140, hideBelow: 768 },
		cell: ({ getValue }) => (
			<span className="block truncate font-mono text-xs text-muted-foreground">
				{/* data-honesty-ignore: ip address is a documented OPTIONAL field — a server-side event has none, not fabricated identity data */}
				{getValue<string | null>() || '-'}
			</span>
		),
	},
	{
		id: 'created_at',
		header: t('common:created-at'),
		accessorKey: 'createdAt',
		meta: { icon: COLUMN_ICONS.date, icon: COLUMN_ICONS.date, width: 200 },
		cell: ({ getValue }) => {
			const createdAt = getValue<Date | null>();
			return (
				<span className="block truncate font-normal">
					{formatDateTime(createdAt, locale)}
				</span>
			);
		},
	},
];
