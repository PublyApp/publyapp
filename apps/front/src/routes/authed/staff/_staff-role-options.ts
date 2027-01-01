import type { StaffRoleItem } from '@org/client-ts/models/index';

export type StaffRoleOption = {
	value: string;
	label: string;
	description?: string;
	/** The viewer may not give this role: it stays listed, not choosable. */
	isDisabled?: boolean;
};

type BuildStaffRoleOptionsArgs = {
	roles:
		| Array<Pick<StaffRoleItem, 'id' | 'name' | 'description' | 'mayGive'>>
		| null
		| undefined;
	selectedRoleIds: string[];
	knownRoleNames: ReadonlyMap<string, string>;
	/** Roles the person already has: always choosable, they can be put back. */
	heldRoleIds?: readonly string[];
	/** Said on a role the viewer may not give (its grey line). */
	unavailableReason?: string;
	includeDescriptions?: boolean;
};

const getStaffRoleId = (role: Pick<StaffRoleItem, 'id'>): string | undefined =>
	typeof role.id === 'string' && role.id.length > 0 ? role.id : undefined;

export const collectSelectedRoleIds = (
	roleIdGroups: Array<readonly string[] | undefined> | undefined,
): string[] => {
	const selected = new Set<string>();
	for (const roleIds of roleIdGroups ?? []) {
		for (const roleId of roleIds ?? []) {
			if (roleId) {
				selected.add(roleId);
			}
		}
	}

	return [...selected];
};

export const rememberStaffRoleNames = (
	knownRoleNames: Map<string, string>,
	roles: Array<Pick<StaffRoleItem, 'id' | 'name'>> | null | undefined,
) => {
	for (const role of roles ?? []) {
		const roleId = getStaffRoleId(role);
		const label = role.name?.trim();
		if (!roleId || !label) {
			continue;
		}

		knownRoleNames.set(roleId, label);
	}
};

/** A role the viewer may not give is listed, not choosable, with the reason;
 * one the person already has stays choosable. */
const lockWhenNotGivable = (
	option: StaffRoleOption,
	mayGive: boolean | null | undefined,
	heldRoleIds: readonly string[],
	reason: string | undefined,
): StaffRoleOption =>
	mayGive === false && !heldRoleIds.includes(option.value)
		? { ...option, isDisabled: true, description: reason ?? option.description }
		: option;

export const buildStaffRoleOptions = ({
	roles,
	selectedRoleIds,
	knownRoleNames,
	heldRoleIds = [],
	unavailableReason,
	includeDescriptions = false,
}: BuildStaffRoleOptionsArgs): StaffRoleOption[] => {
	const options: StaffRoleOption[] = [];
	const seen = new Set<string>();

	for (const role of roles ?? []) {
		const roleId = getStaffRoleId(role);
		if (!roleId || seen.has(roleId)) {
			continue;
		}

		const description = includeDescriptions
			? role.description?.trim()
			: undefined;
		const option: StaffRoleOption = {
			value: roleId,
			label: role.name?.trim() || knownRoleNames.get(roleId) || roleId,
		};
		if (description) {
			option.description = description;
		}
		options.push(
			lockWhenNotGivable(option, role.mayGive, heldRoleIds, unavailableReason),
		);
		seen.add(roleId);
	}

	for (const roleId of selectedRoleIds) {
		if (!roleId || seen.has(roleId)) {
			continue;
		}

		options.push({
			value: roleId,
			label: knownRoleNames.get(roleId) || roleId,
		});
		seen.add(roleId);
	}

	return options;
};

/** One line saying why some chips are greyed (the per-chip reason is only a tooltip). */
export const toLockedRolesHint = (
	options: { isDisabled?: boolean }[],
	t: (key: string) => string,
): string | undefined =>
	options.some((option) => option.isDisabled)
		? t('common:roles-unavailable-for-you-hint')
		: undefined;
