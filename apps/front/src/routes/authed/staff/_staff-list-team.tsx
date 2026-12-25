import type { ListPanelGroup } from '~/components/list/filter-panel';
import { STAFF_SECTION_ICONS } from '~/lib/navigation/route-metadata';
import {
	useStaffTeamCounterData,
	type StaffTeamOverviewQueries,
} from '~/lib/query/staff-team-counters';

import type {
	StaffInvitationListCounts,
	StaffUserListCounts,
} from '@org/client-ts/models/index';

export type StaffTeamSection = 'staff' | 'invitations' | 'roles' | 'audit';

export type StaffTeamPath =
	| '/staff/staff-users'
	| '/staff/invitations'
	| '/staff/roles'
	| '/staff/audit-logs';

type Translate = (key: string, options?: Record<string, unknown>) => string;

export type StaffTeamOverview = {
	counts: {
		staff: number | null;
		invitations: number | null;
		roles: number | null;
	};
	/** Whole-collection facets behind the StatCards (never the page filters). */
	staffCounts: StaffUserListCounts | null;
	invitationCounts: StaffInvitationListCounts | null;
	/** Every staff role with its assignment count (the panel's Profils). */
	roles: { id: string; name: string; memberCount: number }[];
};

export const useStaffTeamOverview = ({
	staff,
	invitations,
	roles,
}: StaffTeamOverviewQueries = {}): StaffTeamOverview => {
	// preload-exempt: side-panel counters (the page's own list is warmed by its loader; a filtered list's whole-collection count is secondary data)
	const { staffData, invitationsData, rolesData } = useStaffTeamCounterData({
		staff,
		invitations,
		roles,
	});

	return {
		counts: {
			staff: staffData?.totalCount ?? null,
			invitations: invitationsData?.totalCount ?? null,
			roles: rolesData?.totalCount ?? null,
		},
		staffCounts: staffData?.counts ?? null,
		invitationCounts: invitationsData?.counts ?? null,
		roles: (rolesData?.data ?? []).flatMap((role) =>
			role.id
				? [
						{
							id: role.id,
							name: role.name ?? '',
							memberCount: role.userAccountCount ?? 0,
						},
					]
				: [],
		),
	};
};

/** The staff shell's section links, repeated at the top of the page panel so
 * they can carry real counts (route metadata is static). The shell hides its
 * own copy on these pages through `pageOwnsSecondaryPanel`. */
export const buildStaffTeamPanelGroups = (
	t: Translate,
	current: StaffTeamSection,
	counts: StaffTeamOverview['counts'],
	onSelect: (path: StaffTeamPath) => void,
): ListPanelGroup[] => [
	{
		key: 'team',
		title: t('nav-staff'),
		entries: [
			{
				key: 'staff',
				label: t('nav-staff-all-users'),
				icon: <STAFF_SECTION_ICONS.staff />,
				count: counts.staff,
				active: current === 'staff',
				onClick: () => onSelect('/staff/staff-users'),
			},
			{
				key: 'invitations',
				label: t('nav-staff-invitations'),
				icon: <STAFF_SECTION_ICONS.invitations />,
				count: counts.invitations,
				active: current === 'invitations',
				onClick: () => onSelect('/staff/invitations'),
			},
			{
				key: 'roles',
				label: t('nav-staff-roles'),
				icon: <STAFF_SECTION_ICONS.roles />,
				count: counts.roles,
				active: current === 'roles',
				onClick: () => onSelect('/staff/roles'),
			},
			{
				key: 'audit',
				label: t('nav-staff-audit-logs'),
				icon: <STAFF_SECTION_ICONS.audit />,
				// A view, not a collection: no counter (§2.8).
				active: current === 'audit',
				onClick: () => onSelect('/staff/audit-logs'),
			},
		],
	},
];

/**
 * The staff list's « Profils » shortcuts: every staff role with its
 * assignment count, as the prototype's panel. The staff-list API exposes no
 * role facet, so an entry opens the role's own member list rather than
 * pretending to filter rows it cannot see.
 */
export const buildStaffRolesPanelGroup = (
	t: Translate,
	roles: StaffTeamOverview['roles'],
	onSelect: (roleId: string) => void,
): ListPanelGroup[] => [
	{
		key: 'staff-roles',
		title: t('roles'),
		entries: roles.map((role) => ({
			key: `role:${role.id}`,
			label: role.name,
			icon: <STAFF_SECTION_ICONS.roles />,
			count: role.memberCount,
			active: false,
			onClick: () => onSelect(role.id),
		})),
	},
];
