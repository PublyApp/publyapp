import { IconToggleRight } from '@tabler/icons-react';
import { COLUMN_ICONS } from '~/components/table/column-icons';
import type { ColumnDef } from '~/components/table/column-type';
import { Switch } from '~/components/ui/switch';
import type { StaffTenantUserRow } from '~/lib/query/staff-tenant-users';

import { MemberIdentityLink } from '../../_member-identity-link';

type Translate = (key: string, options?: Record<string, unknown>) => string;

/**
 * Per-row assign/unassign toggle, seeded from the batch "resolve assignment"
 * read (#875) so a row's switch starts checked when the tenant member is
 * already assigned — not just when THIS drawer session toggled it. Every
 * toggle click is still a single, immediately-persisted POST/DELETE against
 * the real per-member endpoint; the resolve read only feeds the initial
 * (and post-refresh) checked state.
 *
 * The first column links with the row's GLOBAL `id` (the tenant-users
 * candidate-list identity, matching `/users/{userId}`), per the mandatory
 * entity-link convention (docs/guides/front/conventions.md:254-258) —
 * step4b-rereview MAJOR 5. The assign/unassign toggle is keyed by
 * `userAccountId` (the tenant membership id the resolve/assign/unassign
 * endpoints all require), NEVER `row.id` — step4b-review BLOCKER 1. A row
 * whose assignment status has not resolved yet renders DISABLED rather than
 * unchecked-and-actionable, which would misrepresent an actually-assigned
 * member as available to assign (step4b-review MAJOR 3).
 */
export const makeAssignMembersColumns = (
	tenantId: string,
	t: Translate,
	assignedIds: Set<string>,
	resolvedIds: Set<string>,
	pendingIds: Set<string>,
	onToggle: (row: StaffTenantUserRow, checked: boolean) => void,
): ColumnDef<StaffTenantUserRow>[] => [
	{
		id: 'name',
		header: t('list-column-member'),
		enableSorting: false,
		meta: { icon: COLUMN_ICONS.person, width: 'fluid' },
		cell: ({ row }) => (
			<MemberIdentityLink
				person={row.original}
				tenantId={tenantId}
				userId={row.original.id}
			/>
		),
	},
	{
		id: 'assigned',
		header: () => <span className="sr-only">{t('assign-members')}</span>,
		enableSorting: false,
		meta: { icon: IconToggleRight, width: 64, align: 'center' },
		cell: ({ row }) => {
			const userAccountId = row.original.userAccountId;

			return (
				<Switch
					checked={assignedIds.has(userAccountId)}
					disabled={
						pendingIds.has(userAccountId) || !resolvedIds.has(userAccountId)
					}
					onCheckedChange={(checked) => onToggle(row.original, checked)}
					aria-label={t('assign-member-toggle-label', {
						name: row.original.displayName,
					})}
					data-testid={`assign-member-toggle-${userAccountId}`}
				/>
			);
		},
	},
];
