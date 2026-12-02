import type {
	TenantSettingsGeneral,
	TenantSettingsGeneralUpdateInput,
} from '~/lib/query/tenant-settings-general';

import {
	EDITABLE_FIELDS,
	type SettingsGeneralValues,
} from './_settings-general-schema';

type EditableField = (typeof EDITABLE_FIELDS)[number];

const toTrimmedOrNull = (value: string | undefined): string | null =>
	(value ?? '').trim() || null;

const toValueOrNull = (value: string | undefined): string | null =>
	value || null;

/**
 * One normalizer per editable field, keyed by the same list the submit loop
 * walks: no per-field `if` ladder, and the table is the single place where a
 * field's empty-input rule lives.
 */
const FIELD_NORMALIZERS = {
	name: (value: string | undefined) => value ?? '',
	logoUrl: toTrimmedOrNull,
	legalName: toTrimmedOrNull,
	description: toTrimmedOrNull,
	websiteUrl: toTrimmedOrNull,
	billingEmail: toTrimmedOrNull,
	supportEmail: toTrimmedOrNull,
	defaultLocale: toValueOrNull,
	timezone: toValueOrNull,
} satisfies Record<EditableField, (value: string | undefined) => string | null>;

/** The form's initial values, hydrated once from the loaded settings. */
export const toSettingsGeneralFormValues = (
	settings: TenantSettingsGeneral,
): SettingsGeneralValues => ({
	name: settings.name,
	logoUrl: settings.logoUrl ?? '',
	legalName: settings.legalName ?? '',
	description: settings.description ?? '',
	websiteUrl: settings.websiteUrl ?? '',
	billingEmail: settings.billingEmail ?? '',
	supportEmail: settings.supportEmail ?? '',
	defaultLocale: settings.defaultLocale ?? '',
	timezone: settings.timezone ?? '',
});

/** Only the fields the user actually changed, normalized for the PATCH. */
export const toSettingsGeneralUpdateInput = (
	values: SettingsGeneralValues,
	dirtyFields: Partial<Record<EditableField, boolean>>,
	tenantId: string,
): TenantSettingsGeneralUpdateInput => {
	const input: TenantSettingsGeneralUpdateInput = { tenantId };

	for (const field of EDITABLE_FIELDS) {
		if (!dirtyFields[field]) {
			continue;
		}
		if (field === 'name') {
			input.name = values.name ?? '';
			continue;
		}
		input[field] = FIELD_NORMALIZERS[field](values[field]);
	}

	return input;
};
